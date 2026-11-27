const company = 'Simple Credit Limited';
const assignment = 'status:Declined';

// The dashboard records the staff choice before asking the notification service to run.
// Claim that choice once, and use contact details from the same stored lead.
export async function applySimpleCreditDecline(db, id, notify) {
  if (!id) throw Object.assign(new Error('A lead ID is required.'), {status: 400});
  const selected = query => query.eq('id', id).eq('company_name', company).eq('assignment', assignment);
  const write = await selected(db.from('loan_applications').update({status: 'Declined'}))
    .or('status.neq.Declined,status.is.null').select('id,email,phone_number').maybeSingle();
  if (write.error) throw new Error('Unable to save the lead status. Please try again.');
  if (!write.data) {
    const current = await selected(db.from('loan_applications').select('status')).maybeSingle();
    if (current.error) throw new Error('Unable to confirm the lead status.');
    if (current.data?.status !== 'Declined') throw Object.assign(new Error('The assignment changed. Refresh the leads list.'), {status: 409});
    return {success: true, status: 'Declined', message: 'Lead already declined.'};
  }

  try {
    const sent = await notify(write.data);
    return {success: true, status: 'Declined', message: sent
      ? 'Lead declined. Customer notification sent.'
      : 'Lead declined. No customer notification was sent.'};
  } catch {
    return {success: true, status: 'Declined', notificationWarning: true,
      message: 'Lead declined. Customer notification could not be confirmed.'};
  }
}
