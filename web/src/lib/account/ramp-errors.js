export function rampError(error,t) {
  const messages={
    QUOTE_EXPIRED:'This quote expired. Review the conversion again.',RAMP_CREDENTIALS_UNAVAILABLE:'The payment service is unavailable. Try again shortly.',INVALID_REQUEST:'Check the amount and currency.',NOT_FOUND:'This order was not found.',
    RAMP_UNAVAILABLE:'The payment service is unavailable. Try again shortly.',
    RAMP_PROVIDER_UNAVAILABLE:'The payment service is unavailable. Try again shortly.',
    IDEMPOTENCY_CONFLICT:'This order was already reviewed with different details. Start again.',
    RAMP_ORDER_PENDING:'An earlier order is still being checked. View it in Activity before starting again.',
    NETWORK_UNCONFIRMED:'The connection was interrupted. Check this order before trying again.',
  };
  return t(messages[error?.code]||'Could not start this order.');
}
