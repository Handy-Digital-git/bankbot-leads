import test from 'node:test';
import assert from 'node:assert/strict';
import {applySimpleCreditStatus, simpleCreditStatuses, smsDestination} from '../application-platform/simple-credit-status.js';

function fixture(overrides = {}, writeError = false) {
  const row = {id:'test', company_name:'Simple Credit Limited', assignment:'status:Declined', status:'New', ...overrides};
  const db = {from(table) {
    assert.equal(table,'loan_applications');
    const filters = [];
    let update, transitionOnly = false;
    return {
      select() {return this;},
      update(values) {update = values; return this;},
      eq(key,value) {filters.push([key,value]); return this;},
      or(condition) {assert.equal(condition,`status.neq."${update.status}",status.is.null`); transitionOnly=true; return this;},
      async maybeSingle() {
        if(writeError && update) return {error: new Error('write failed')};
        if(!filters.every(([k,v])=>row[k]===v) || (transitionOnly && row.status===update.status))return {data:null};
        if(update)Object.assign(row,update);
        return {data:{...row}};
      }
    };
  }};
  return {row,db};
}
test('a recorded staff decline persists with no template and is idempotent',async()=>{
  const {row,db}=fixture();let attempts=0;
  const notify=async()=>{attempts++;assert.equal(row.status,'Declined');return false;};
  const first=await applySimpleCreditStatus(db,row.id,'Declined',notify);
  assert.match(first.message,/No customer notification/);
  assert.equal((await applySimpleCreditStatus(db,row.id,'Declined',notify)).success,true);
  assert.equal(attempts,1);
});
test('delivery failure preserves the status and reports the notification outcome',async()=>{
  const {db,row}=fixture();
  const result=await applySimpleCreditStatus(db,row.id,'Declined',async()=>{throw Error('Provider unavailable');});
  assert.equal(result.notificationWarning,true);assert.equal(row.status,'Declined');
});
test('saved contacts are used when a configured notification is sent',async()=>{
  const {db,row}=fixture({phone_number:'07700900123'});
  const result=await applySimpleCreditStatus(db,row.id,'Declined',async lead=>{assert.equal(lead.phone_number,row.phone_number);return true;});
  assert.match(result.message,/accepted for delivery/);
});
test('a newer assignment, another tenant or a failed write never initiates a notification',async()=>{
  for(const [overrides,failed] of [[{assignment:'Issued',status:'Issued'},false],[{company_name:'Other'},false],[{},true]]){
    const {db,row}=fixture(overrides,failed);const before=row.status;
    let calls=0;
    await assert.rejects(applySimpleCreditStatus(db,row.id,'Declined',async()=>{calls++;}));
    assert.equal(row.status,before);assert.equal(calls,0);
  }
});

for (const status of simpleCreditStatuses) test(status+' persists when the company has no message template',async()=>{
  const {row,db}=fixture({assignment:'status:'+status,status:null});let calls=0;
  const notify=async()=>{calls++;return false;};
  assert.equal((await applySimpleCreditStatus(db,row.id,status,notify)).status,status);
  assert.equal(row.status,status);
  await applySimpleCreditStatus(db,row.id,status,notify);
  assert.equal(calls,1);
});
test('unsupported selections cannot change a status',async()=>{
  const {row,db}=fixture();await assert.rejects(applySimpleCreditStatus(db,row.id,'unexpected',()=>{}),/Unknown status/);
  assert.equal(row.status,'New');
});
test('SMS uses international format for UK mobile numbers and preserves international destinations',()=>{
  for(const number of ['07700 900123','+44 7700 900123','00447700900123','447700900123'])assert.equal(smsDestination(number),'+447700900123');
  assert.equal(smsDestination('+1 (202) 555-0100'),'+12025550100');
  assert.throws(()=>smsDestination('not a number'),/Invalid SMS/);
});
