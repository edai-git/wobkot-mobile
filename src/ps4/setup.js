// PS4 AIO setup boundary (E9/T-903).
function setup() {
  logger.info('Environment setup started...');
  logger.info('Block AIO...');

  build_reqs1(NUM_WORKER, block_ss[0]);
  spray_aio(AIO_CMD_READ | AIO_CMD_MULTI, NUM_WORKER, block_ids);
  logger.debug(`block_ids: ${block_ids.hex()}`);

  logger.info('Spray AIO...');
  build_reqs1(NUM_REQS);
  spray_aio(AIO_CMD_READ, NUM_REQS, spray_ids);
  process_aio(AIO_OP_CANCEL, spray_ids);

  logger.info('Environment setup completed !!');
}
