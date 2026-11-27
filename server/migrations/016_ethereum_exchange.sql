ALTER TABLE exchange_orders ADD COLUMN evm_deposit_hash text CHECK(evm_deposit_hash ~ '^0x[0-9a-f]{64}$');
CREATE UNIQUE INDEX exchange_orders_evm_deposit_hash ON exchange_orders(evm_deposit_hash) WHERE evm_deposit_hash IS NOT NULL;
