import test from 'node:test';
import assert from 'node:assert/strict';
import {applySimpleCreditDecline} from '../application-platform/simple-credit-decline.js';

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
      or(condition) {assert.equal(condition,'status.neq.Declined,status.is.null'); transitionOnly=true; return this;},
      async maybeSingle() {
        if(writeError && update) return {error: new Error('write failed')};
        if(!filters.every(([k,v])=>row[k]===v) || (transitionOnly && row.status==='Declined'))return {data:null};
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
  const first=await applySimpleCreditDecline(db,row.id,notify);
  assert.match(first.message,/No customer notification/);
  assert.equal((await applySimpleCreditDecline(db,row.id,notify)).success,true);
  assert.equal(attempts,1);
});
test('delivery failure preserves the status and reports the notification outcome',async()=>{
  const {db,row}=fixture();
  const result=await applySimpleCreditDecline(db,row.id,async()=>{throw Error('Provider unavailable');});
  assert.equal(result.notificationWarning,true);assert.equal(row.status,'Declined');
});
test('saved contacts are used when a configured notification is sent',async()=>{
  const {db,row}=fixture({phone_number:'07700900123'});
  const result=await applySimpleCreditDecline(db,row.id,async lead=>{assert.equal(lead.phone_number,row.phone_number);return true;});
  assert.match(result.message,/notification sent/);
});
test('a newer assignment, another tenant or a failed write never initiates a notification',async()=>{
  for(const [overrides,failed] of [[{assignment:'Issued',status:'Issued'},false],[{company_name:'Other'},false],[{},true]]){
    const {db,row}=fixture(overrides,failed);const before=row.status;
    let calls=0;
    await assert.rejects(applySimpleCreditDecline(db,row.id,async()=>{calls++;}));
    assert.equal(row.status,before);assert.equal(calls,0);
  }
});
