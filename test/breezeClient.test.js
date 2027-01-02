'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const axios=require('axios');
const {createBreezeClient}=require('../lib/breezeClient');

test('Breeze client uses upgraded Axios with the existing API contract and safe limits', async(t)=>{
  const original=axios.defaults.adapter;
  t.after(()=>{axios.defaults.adapter=original;});
  const fixture=[{first_name:'Synthetic',last_name:'Person'}];
  const controller=new AbortController();
  let called=false;
  axios.defaults.adapter=async(config)=>{
    called=true;
    assert.equal(config.method,'get');
    assert.equal(config.baseURL,'https://placeholder.breezechms.com/api');
    const url=new URL(config.url,'https://example.invalid');
    assert.equal(url.pathname,'/people');
    assert.equal(url.searchParams.get('details'),'1');
    assert.equal(url.searchParams.get('filter_json'),JSON.stringify({883493060:'*'}));
    assert.equal(config.headers.get('Api-Key'),'synthetic-key');
    assert.equal(config.timeout,60000);
    assert.equal(config.maxRedirects,0);
    assert.equal(config.maxContentLength,20*1024*1024);
    assert.equal(config.signal,controller.signal);
    return {data:fixture,status:200,statusText:'OK',headers:{},config};
  };
  const fetchPeople=createBreezeClient({subdomain:'placeholder',apiKey:'synthetic-key'});
  assert.deepEqual(await fetchPeople(controller.signal),fixture);
  assert(called);
});
