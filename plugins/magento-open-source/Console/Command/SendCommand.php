<?php
declare(strict_types=1);
namespace BlockSign\Magento\Console\Command;

use BlockSign\Magento\Model\Processor;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

final class SendCommand extends Command
{
    public function __construct(private Processor $processor, ?string $name = null) { parent::__construct($name); }
    protected function configure(): void
    {
        $this->setName('blocksign:esign:send')->setDescription('Send one assigned Magento invoice through BlockSign')
            ->addArgument('invoice-id', InputArgument::REQUIRED, 'Numeric Magento invoice entity ID')
            ->addOption('type', null, InputOption::VALUE_REQUIRED, 'signature (default) or pod')
            ->addOption('level', null, InputOption::VALUE_REQUIRED, 'ees, fes or qes', 'ees')
            ->addOption('page', null, InputOption::VALUE_REQUIRED, 'Signature page', '1')
            ->addOption('x', null, InputOption::VALUE_REQUIRED, 'Signature X coordinate', '50')
            ->addOption('y', null, InputOption::VALUE_REQUIRED, 'Signature Y coordinate', '50');
    }
    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $row = $this->processor->start((int) $input->getArgument('invoice-id'), (string) $input->getOption('level'),
            (int) $input->getOption('page'), (float) $input->getOption('x'), (float) $input->getOption('y'),
            $input->getOption('type'));
        $output->writeln(sprintf('BlockSign request %d: %s', $row['entity_id'], $row['status']));
        return Command::SUCCESS;
    }
}
