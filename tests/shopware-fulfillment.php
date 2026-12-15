<?php

declare(strict_types=1);

namespace Shopware\Core\Checkout\Order\Aggregate\OrderTransaction {
    final class OrderTransactionStates
    {
        public const STATE_PAID = 'paid';
        public const STATE_REFUNDED = 'refunded';
        public const STATE_PARTIALLY_REFUNDED = 'refunded_partially';
        public const STATE_CHARGEBACK = 'chargeback';
    }
}

namespace Shopware\Core\Checkout\Order {
    final class OrderStates
    {
        public const STATE_CANCELLED = 'cancelled';
    }

    class OrderEntity
    {
        public function __construct(
            private array $products,
            private string $state = 'open',
            private string $transaction = 'paid',
            private string $customer = 'customer-id',
        ) {
        }

        public function getStateMachineState(): object
        {
            return new class($this->state) {
                public function __construct(private string $state) {}
                public function getTechnicalName(): string { return $this->state; }
            };
        }

        public function getSalesChannelId(): string { return 'sales-channel'; }
        public function getCurrencyId(): string { return 'currency-id'; }
        public function getAmountTotal(): float { return 49.90; }
        public function getOrderCustomer(): object
        {
            return new class($this->customer) {
                public function __construct(private string $customer) {}
                public function getCustomerId(): string { return $this->customer; }
            };
        }
        public function getLineItems(): array
        {
            return array_map(static fn (array $line): object => new class($line) {
                public function __construct(private array $line) {}
                public function getProductId(): string { return $this->line[0]; }
                public function getQuantity(): int { return $this->line[1]; }
            }, $this->products);
        }
        public function getTransactions(): array
        {
            return [new class($this->transaction) {
                public function __construct(private string $state) {}
                public function getStateMachineState(): object
                {
                    return new class($this->state) {
                        public function __construct(private string $state) {}
                        public function getTechnicalName(): string { return $this->state; }
                    };
                }
            }];
        }
        public function getPrimaryOrderTransaction(): object
        {
            return $this->getTransactions()[0];
        }
    }
}

namespace Shopware\Core\Checkout\Customer {
    final class CustomerEntity {}
}

namespace Shopware\Core\Framework {
    final class Context
    {
        public const SYSTEM_SCOPE = 'system';
    }
}

namespace Shopware\Core\Framework\DataAbstractionLayer\Search {
    final class Criteria
    {
        public function __construct(array $ids) {}
        public function addAssociations(array $associations): self { return $this; }
    }
}

namespace Shopware\Core\Framework\DataAbstractionLayer {
    final class EntityRepository
    {
        public function search(mixed $criteria, mixed $context): object
        {
            return new class {
                public function getEntities(): object
                {
                    return new class {
                        public function first(): mixed { return null; }
                    };
                }
            };
        }
    }
}

namespace {
    use BlockSign\Shopware\Checkout\Fulfillment;
    use Shopware\Core\Checkout\Order\OrderEntity;
    use Shopware\Core\Framework\DataAbstractionLayer\EntityRepository;

    $plugin = $argv[1] ?? __DIR__ . '/../plugins/shopware';
    require "$plugin/src/Core/RequiredSignatures.php";
    require "$plugin/src/Checkout/Fulfillment.php";

    function checkShopwareFulfillment(bool $ok, string $message): void
    {
        if (!$ok) {
            throw new RuntimeException($message);
        }
    }

    $fulfillment = new Fulfillment(new EntityRepository(), new EntityRepository());
    $state = [
        'channel' => 'sales-channel',
        'currency' => 'currency-id',
        'amount' => 49.90,
        'customer' => 'customer-id',
        'products' => ['product-a' => 1, 'product-b' => 2],
        'documents' => [['completed' => true]],
        'group' => null,
    ];

    checkShopwareFulfillment(
        $fulfillment->allowed(new OrderEntity([['product-b', 2], ['product-a', 1]]), $state),
        'An unchanged paid and confirmed order was not released.'
    );
    checkShopwareFulfillment(
        !$fulfillment->eligible(new OrderEntity([['product-a', 1], ['product-b', 2], ['product-c', 1]]), $state),
        'An added order line retained a confirmation for a different product set.'
    );
    checkShopwareFulfillment(
        !$fulfillment->eligible(new OrderEntity([['product-a', 1], ['product-b', 3]]), $state),
        'A changed quantity retained the checkout confirmation.'
    );
    checkShopwareFulfillment(
        !$fulfillment->eligible(new OrderEntity([['product-a', 1]]), $state),
        'A removed order line retained the checkout confirmation.'
    );
    checkShopwareFulfillment(
        !$fulfillment->allowed(new OrderEntity([['product-a', 1], ['product-b', 2]], transaction: 'refunded'), $state),
        'A refunded order remained eligible for fulfillment.'
    );
    checkShopwareFulfillment(
        !$fulfillment->eligible(new OrderEntity([['product-a', 1], ['product-b', 2]], customer: 'other-customer'), $state),
        'A different customer inherited the confirmation.'
    );

    $legacy = $state;
    $legacy['products'] = ['product-a'];
    checkShopwareFulfillment(
        $fulfillment->eligible(new OrderEntity([['product-a', 1], ['unprotected-product', 1]]), $legacy),
        'A legacy protected-product snapshot lost its documented compatibility.'
    );

    echo "PASS Shopware fulfillment requires exact current product quantities and account binding\n";
}
