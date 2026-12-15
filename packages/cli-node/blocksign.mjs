#!/usr/bin/env node
import { cli } from "@blocksign/esign-core/connect-cli";
await cli(process.argv.slice(2));
