<?php
declare(strict_types=1);
namespace BlockSign\Magento\Console\Command;

use BlockSign\Magento\Model\Processor;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

final class SyncCommand extends Command
{
    public function __construct(private Processor $processor, ?string $name = null) { parent::__construct($name); }
    protected function configure(): void
    {
        $this->setName('blocksign:esign:sync')->setDescription('Reconcile pending BlockSign invoice requests and archive confirmed evidence')
            ->addOption('limit', null, InputOption::VALUE_REQUIRED, 'Maximum requests', '50');
    }
    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $rows = $this->processor->sync((int) $input->getOption('limit'));
        foreach ($rows as $row) { $output->writeln(sprintf('BlockSign request %d: %s', $row['entity_id'], $row['status'])); }
        return Command::SUCCESS;
    }
}
