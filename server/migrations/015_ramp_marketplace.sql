ALTER TABLE fiat_orders ADD COLUMN quote_id uuid REFERENCES changelly_fiat_quotes(id);
CREATE UNIQUE INDEX fiat_orders_quote_unique ON fiat_orders(quote_id) WHERE quote_id IS NOT NULL;
CREATE UNIQUE INDEX changelly_fiat_orders_quote_unique ON changelly_fiat_orders(quote_id);
