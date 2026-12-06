export type FiftyCaptureLike = {
  broker_id: string;
  fifty_broker_id?: string | null;
  co_broker_ids?: string[] | null;
  is_fifty?: boolean | null;
  property_value: number;
};

/** Lista todos os corretores que dividem a captação (principal + parceiros), sem repetições. */
export function captureBrokerIds(capture: FiftyCaptureLike): string[] {
  const ids = [capture.broker_id];
  const partners = [
    ...(Array.isArray(capture.co_broker_ids) ? capture.co_broker_ids : []),
    ...(capture.fifty_broker_id ? [capture.fifty_broker_id] : []),
  ];
  for (const id of partners) {
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function isFiftyCapture(capture: FiftyCaptureLike): boolean {
  return captureBrokerIds(capture).length > 1;
}

export function captureShareForBroker(capture: FiftyCaptureLike, brokerId: string | null | undefined): number {
  if (!brokerId) return 0;
  const participants = captureBrokerIds(capture);
  return participants.includes(brokerId) ? 1 / participants.length : 0;
}

export function captureValueForBroker(capture: FiftyCaptureLike, brokerId: string | null | undefined): number {
  return Number(capture.property_value) * captureShareForBroker(capture, brokerId);
}

/** Rótulo curto da divisão, ex.: "0,5" para dois corretores e "0,33" para três. */
export function captureShareLabel(share: number): string {
  return share.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}
