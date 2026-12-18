#!/usr/bin/env node
import { main } from './run.mjs'
process.exitCode = await main(process.argv.slice(2), 'skill')
