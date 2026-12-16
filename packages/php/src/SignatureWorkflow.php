<?php

declare(strict_types=1);

namespace BlockSign\ESign;

use Closure;
use RuntimeException;

final class SignatureWorkflow
{
    public function __construct(private Client $client)
    {
    }

    public function advance(array $state, Closure $persist, Closure $readAgreement): bool
    {
        $client = $this->client;
        $placement = SignatureSettings::validate($state['placement'] ?? SignatureSettings::DEFAULTS);
        if (isset($state['placement'])) {
            $state['placement']['signature_level'] = $placement['signature_level'];
        }
        $deliveryProof = $placement['signature_level'] === SignatureSettings::DELIVERY_PROOF;
        $recipient = SignatureSettings::recipient($state);
        if ($state['phase'] === 'upload') {
            $pdf = $readAgreement();
            if ($pdf === false || strlen($pdf) > 10 * 1024 * 1024
                || !hash_equals($state['agreement_hash'], hash('sha256', $pdf))) {
                throw new RuntimeException('Agreement file does not match the order.');
            }

            Client::validatePdf($pdf);
            $state['phase'] = 'upload_pending_review';
            $persist($state);
            $state['document_id'] = $client->upload($pdf, $deliveryProof);
            $state['phase'] = $deliveryProof ? 'delivery_invite' : 'prepare';
            $persist($state);
        }

        if ($deliveryProof) {
            return $this->advanceDelivery($state, $persist);
        }

        if ($state['phase'] === 'prepare') {
            $state['phase'] = 'prepare_pending_review';
            $persist($state);
            try {
                $state['request_id'] = $client->prepare(
                    $state['document_id'],
                    $recipient,
                    $placement
                );
            } catch (RuntimeException $error) {
                // The documented 409 means the document is not ready or is locked.
                if ($error->getCode() !== 409) {
                    throw $error;
                }
                $state['phase'] = 'prepare';
                $persist($state);
                return true;
            }

            $state['phase'] = 'send';
            $persist($state);
        }

        if ($state['phase'] === 'send') {
            // Persist before the POST. If the response is lost after BlockSign accepted
            // the invitation, the next worker reconciles the known request by GET and
            // never repeats the email-producing operation.
            $state['phase'] = 'verify_send';
            $persist($state);
            $status = $client->send($state['request_id']);
            if (empty($status['sent_at']) && ($status['completed'] ?? false) !== true) {
                return true;
            }
            $state['phase'] = 'status';
            $persist($state);
        }

        if ($state['phase'] === 'status' || $state['phase'] === 'verify_send') {
            $status = $client->status($state['request_id']);
            if (($status['request_id'] ?? null) !== $state['request_id']
                || ($status['document_id'] ?? null) !== $state['document_id']) {
                throw new RuntimeException('BlockSign response does not match the order.');
            }
            if (($status['completed'] ?? false) === true) {
                foreach ($status['signers'] ?? [] as $signer) {
                    if (!empty($signer['signed_at']) && strcasecmp($signer['email'] ?? '', $state['signer_email']) === 0) {
                        $state['phase'] = 'status';
                        $state['completed'] = true;
                        $persist($state);
                        return false;
                    }
                }
                throw new RuntimeException('BlockSign has not confirmed the expected signer.');
            }
            if ($state['phase'] === 'verify_send' && !empty($status['sent_at'])) {
                $state['phase'] = 'status';
                $persist($state);
            }
            return !in_array($status['status'] ?? '', ['canceled', 'cancelled', 'declined', 'expired'], true);
        }

        return false;
    }
    private function advanceDelivery(array $state, Closure $persist): bool
    {
        if ($state['phase'] === 'delivery_invite') {
            $state['phase'] = 'delivery_invite_pending_review';
            $persist($state);
            try {
                $this->client->inviteDelivery($state['document_id'], $state['signer_email'], $state);
            } catch (RuntimeException $error) {
                if ($error->getCode() !== 409) {
                    throw $error;
                }
                $state['phase'] = 'delivery_invite';
                $persist($state);
                return true;
            }
            $state['phase'] = 'delivery_status';
            $persist($state);
        }

        if ($state['phase'] !== 'delivery_status') {
            return false;
        }
        if (!$this->client->deliveryAccepted($state['document_id'], $state['signer_email'])) {
            return true;
        }
        $state['completed'] = true;
        $persist($state);
        return false;
    }

}
