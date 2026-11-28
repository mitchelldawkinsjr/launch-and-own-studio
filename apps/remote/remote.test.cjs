/* Run with node --test apps/remote/remote.test.cjs. No browser dependencies. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(__dirname + '/remote.js', 'utf8');
function harness() {
  const requests = [], timers = new Map(), handlers = {};
  let id = 0;
  function el(cmd, attrs) { return { disabled: false, textContent: '', style: {}, getAttribute(k) { return k === 'data-cmd' ? cmd : (attrs || {})[k]; } }; }
  const play = el('play-pause'), demo = el('scene.set', {'data-scene':'demo'}), next = el('section.next');
  const buttons = [play, demo, next];
  const grid = {getElementsByTagName:()=>buttons};
  const nodes = {status:el(), grid, pair:el(), 'btn-pair':el(), 'btn-play':play, code:{value:'123456'}};
  const document = {hidden:false, getElementById:k=>nodes[k], addEventListener:(k,fn)=>handlers[k]=fn};
  class XHR {
    open(method,url) { this.method=method; this.url=url; }
    setRequestHeader() {}
    send(body) { this.body=body; requests.push(this); }
    abort() { this.aborted=true; }
    respond(status,data) { this.status=status; this.responseText=JSON.stringify(data); this.readyState=4; this.onreadystatechange(); }
  }
  const sandbox = {document, window:{addEventListener:(k,fn)=>handlers[k]=fn}, XMLHttpRequest:XHR,
    setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id;}, clearTimeout:k=>timers.delete(k), Date, Math, JSON};
  vm.runInNewContext(source,sandbox);
  const state = (playing=false,revision=2)=>({revision,obs:{connected:true,stale:false,recordingActive:true},session:{sectionId:'hook'},prompter:{playing,wpm:140}});
  return {requests,timers,nodes,document,handlers,play,demo,next,state,click:t=>grid.onclick({target:t})};
}
test('cookie-backed initial state, explicit pause and serialized click',()=>{
  const h=harness();
  assert.equal(h.requests[0].url,'/api/state');
  h.requests[0].respond(200,h.state(true));
  assert.equal(h.play.textContent,'Pause');
  h.click(h.play); h.click(h.next);
  assert.equal(h.requests.length,2);
  assert.equal(JSON.parse(h.requests[1].body).type,'prompter.pause');
  h.requests[1].respond(200,{status:'applied'});
  assert.equal(h.requests[2].url,'/api/state');
  h.requests[2].respond(200,h.state(false,3));
  h.click(h.demo);
  assert.equal(JSON.parse(h.requests[3].body).payload.sceneKey,'demo');
});
test('unauthorized disables controls and pair recovers',()=>{
  const h=harness();
  h.requests[0].respond(401,{error:'unauthorized'});
  assert.equal(h.next.disabled,true);
  h.nodes['btn-pair'].onclick();
  assert.equal(h.requests[1].url,'/api/pair');
  h.requests[1].respond(200,{token:'fake',role:'remote'});
  h.requests[2].respond(200,h.state());
  assert.equal(h.next.disabled,false);
});
test('timeout does not replay command; hidden poll delay and lower restart revision',()=>{
  const h=harness();
  h.requests[0].respond(200,h.state(false,20));
  h.click(h.next);
  const alarm=[...h.timers.values()].find(t=>t.ms===4000);
  alarm.fn();
  assert.equal(h.requests[1].aborted,true);
  assert.equal(h.requests[2].url,'/api/state');
  h.document.hidden=true;
  h.requests[2].respond(200,h.state(false,1));
  assert.equal(h.next.disabled,true);
  assert.ok([...h.timers.values()].some(t=>t.ms===5000));
  assert.match(h.nodes.status.textContent,/not retried/);
  h.document.hidden=false;
  h.handlers.visibilitychange();
  [...h.timers.values()].find(t=>t.ms===0).fn();
  h.requests[3].respond(200,h.state(false,1));
  assert.equal(h.next.disabled,false);
  assert.equal(h.requests.filter(x=>x.method==='POST').length,1);
});
