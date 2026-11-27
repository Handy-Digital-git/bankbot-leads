const company = 'Simple Credit Limited';
export const simpleCreditStatuses = ['2nd Account Req', 'Declined', 'Open Banking', 'Out of Area', 'Pre Approved', 'Reapply'];

export function smsDestination(number) {
  const compact = String(number || '').replace(/[\s()-]/g, '');
  if (/^07\d{9}$/.test(compact)) return '+44' + compact.slice(1);
  if (/^447\d{9}$/.test(compact)) return '+' + compact;
  if (/^00[1-9]\d{7,14}$/.test(compact)) return '+' + compact.slice(2);
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  throw new Error('Invalid SMS destination');
}

// Only apply the selection already saved by staff for this lead. Exactly one
// matching status transition can claim the notification, even on request retries.
export async function applySimpleCreditStatus(db, id, status, notify) {
  if (!id) throw Object.assign(new Error('A lead ID is required.'), {status: 400});
  if (!simpleCreditStatuses.includes(status)) throw Object.assign(new Error('Unknown status selection.'), {status: 400});
  const selected = query => query.eq('id', id).eq('company_name', company).eq('assignment', 'status:' + status);
  const write = await selected(db.from('loan_applications').update({status}))
    .or(`status.neq."${status}",status.is.null`).select('id,email,phone_number').maybeSingle();
  if (write.error) throw new Error('Unable to save the lead status. Please try again.');
  if (!write.data) {
    const current = await selected(db.from('loan_applications').select('status')).maybeSingle();
    if (current.error) throw new Error('Unable to confirm the lead status.');
    if (current.data?.status !== status) throw Object.assign(new Error('The assignment changed. Refresh the leads list.'), {status: 409});
    return {success: true, status, message: `Status already set to ${status}.`};
  }

  try {
    const accepted = await notify(write.data);
    return {success: true, status, message: accepted
      ? `Status set to ${status}. Customer notification accepted for delivery.`
      : `Status set to ${status}. No customer notification was sent.`};
  } catch (error) {
    console.warn('Simple Credit status notification failed', {status, code: error?.code || 'delivery-error'});
    return {success: true, status, notificationWarning: true,
      message: `Status set to ${status}. Customer notification could not be confirmed.`};
  }
}
