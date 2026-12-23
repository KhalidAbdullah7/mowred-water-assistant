// Tools over the three sample orders. Eligibility is computed from the order and the rulebook.

export const priceOf = (rules, type, size) => rules[`price_${type}_${size}`].value;

export function get_order_status(order, rules) {
  return {
    orderId: order.id,
    status: order.status,
    waterType: order.waterType,
    size: order.size,
    price: priceOf(rules, order.waterType, order.size),
    delayHours: order.delayHours,
    received: order.received,
  };
}

export function get_driver_info(order) {
  return { orderId: order.id, driver: order.driver.code, rating: order.driver.rating, plate: order.driver.plate };
}

export function check_compensation(order, rules) {
  const price = priceOf(rules, order.waterType, order.size);
  const base = { orderId: order.id, delayHours: order.delayHours, limitHours: rules.comp_delay_hours.value };
  if (order.delayHours <= 0) return { ...base, eligible: false, reason: 'on_time', amount: 0, clause: 'DLY-3' };
  if (order.delayHours < rules.comp_delay_hours.value) return { ...base, eligible: false, reason: 'below_limit', amount: 0, clause: 'DLY-3' };
  if (order.delayCause !== 'provider') return { ...base, eligible: false, reason: 'excluded_cause', amount: 0, clause: 'DLY-6' };
  const amount = Math.min((price * rules.comp_pct.value) / 100, rules.comp_cap.value);
  return { ...base, eligible: true, reason: 'eligible', amount, clause: 'DLY-3' };
}

// Cancelling depends on where the order is now: free before the tanker leaves, a fee on the way, not possible once completed.
export function check_cancellation(order, rules) {
  const price = priceOf(rules, order.waterType, order.size);
  const base = { orderId: order.id, status: order.status, delayHours: order.delayHours };
  if (order.status === 'completed') return { ...base, canCancel: false, reason: 'completed', fee: 0, refund: 0, clause: 'CAN-3' };
  if (order.status === 'confirmed' || order.status === 'preparing') return { ...base, canCancel: true, reason: 'free', fee: 0, refund: price, clause: 'CAN-1' };
  if (order.delayHours >= rules.comp_delay_hours.value && order.delayCause === 'provider') return { ...base, canCancel: true, reason: 'free_late', fee: 0, refund: price, clause: 'CAN-2' };
  return { ...base, canCancel: true, reason: 'fee', fee: rules.late_cancel_fee.value, refund: price - rules.late_cancel_fee.value, clause: 'CAN-2' };
}

export const TOOLS = { get_order_status, get_driver_info, check_compensation, check_cancellation };

// Number phrases for computed lines.
export function hours(n, locale) {
  if (locale === 'en') return `${n} ${n === 1 ? 'hour' : 'hours'}`;
  if (n === 1) return 'ساعة واحدة';
  if (n === 2) return 'ساعتان';
  return n <= 10 ? `${n} ساعات` : `${n} ساعة`;
}

export function riyals(n, locale) {
  if (locale === 'en') return `SAR ${n}`;
  const r = n % 100;
  if (!Number.isInteger(n)) return `${n} ريال`;
  if (r >= 3 && r <= 10) return `${n} ريالات`;
  return r >= 11 ? `${n} ريالًا` : `${n} ريال`;
}
