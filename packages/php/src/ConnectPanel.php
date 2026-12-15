<?php
declare(strict_types=1);

namespace BlockSign\ESign;

/** Caller verifies the operator, POST method and CSRF before passing an action. */
final class ConnectPanel
{
    public static function render(Connect $client, string $owner, string $action, string $csrf): string
    {
        $html = '<section><h3>BlockSign Connect</h3>';
        $button = static fn(string $name, string $title): string =>
            '<button type="submit" class="button btn btn-default" name="blocksign_connect" value="' . $name . '">' . $title . '</button> ';
        $escape = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        try {
            if ($action === 'begin') {
                $challenge = $client->begin($owner);
                if (isset($challenge['complete'])) {
                    require_once __DIR__ . '/ConnectGuide.php';
                    $html .= ConnectGuide::approvalSvg($challenge['complete'], $challenge['code']);
                }
                $html .= '<p><a target="_blank" rel="noopener noreferrer" href="' . $escape($challenge['complete'] ?? $challenge['uri']) .
                    '">BlockSign öffnen</a> · Code <strong>' . $escape($challenge['code']) . '</strong> (' . $challenge['seconds'] .
                    ' s)</p><p>Code bei Bedarf eingeben, im Browser vergleichen und nur bei Übereinstimmung Workspace und Rechte bestätigen. ' .
                    'Bei Bedarf die Abrechnung dort abschließen. Anschließend hier die Freigabe prüfen.</p>';
            } elseif ($action === 'check') {
                $status = $client->poll($owner);
                $html .= isset($status['wait']) ? '<p>Bitte in ' . $status['wait'] . ' Sekunden erneut prüfen.</p>' : self::status($status);
            } elseif ($action === 'status') {
                $html .= self::status($client->status());
            } elseif ($action === 'disconnect') {
                $client->logout();
                $html .= '<p>Verbindung getrennt. Das Firmenabo bleibt bestehen.</p>';
            }
            $html .= '<form method="post">' . $csrf;
            if ($client->linked()) {
                $html .= $button('status', 'Verbindung prüfen') . ($action === 'confirm'
                    ? $button('disconnect', 'Diese Installation jetzt trennen') : $button('confirm', 'Trennen'));
            } else {
                $html .= $button('begin', 'Mit BlockSign verbinden') . $button('check', 'Freigabe prüfen');
            }
            $html .= '</form>';
        } catch (\Throwable) {
            $html .= '<p>Verbindung nicht bestätigt. Bitte Konfiguration und Freigabe prüfen und die Seite erneut öffnen.</p>';
        }
        return $html . '</section>';
    }

    private static function status(array $info): string
    {
        $name = htmlspecialchars($info['organization']['name'] ?? '', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $ready = $info['can_send'] && $info['billing_state'] === 'ready' && $info['next_action'] === 'none';
        $result = !empty($info['missing_scopes']) ? 'Signaturrechte fehlen.' :
            ($ready ? 'Signaturversand freigegeben.' : 'Bitte Abrechnung und Berechtigungen prüfen.');
        return '<p>' . $name . ' · ' . $result . '</p>';
    }
}
