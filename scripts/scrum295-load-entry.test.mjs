// Adapter controls, not a k6 replay: link the real ESM entry to synthetic k6
// modules so callback preservation, thresholds and evidence scope are executable.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

async function entry() {
  const state={calls:[],sleeps:[],metrics:{}};
  class Counter { constructor(name){this.row=state.metrics[name]={count:0};} add(v){this.row.count+=v;} }
  class Trend { constructor(name){this.row=state.metrics[name]={samples:[]};} add(v){this.row.samples.push(v);} }
  const originalOptions={scenarios:{parents:{vus:260},drivers:{vus:40}},thresholds:{
    "http_req_duration{phase:signin-password}":["p(95)<3000"],sign_in_duration:["p(95)<3000"],checks:["rate==1"]}};
  const context=vm.createContext({Date:{now:()=>1234}});
  const stub=values=>new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v);},{context});
  const setup=()=>{state.calls.push("setup");return "seed";};
  const modules={
    "./load.js":stub({options:originalOptions,setup,parent:data=>state.calls.push(["parent",data]),driver:data=>state.calls.push(["driver",data]),burst:data=>state.calls.push(["burst",data])}),
    "k6/execution":stub({default:{scenario:{startTime:1000}}}),
    "k6":stub({sleep:value=>state.sleeps.push(value)}),
    "k6/metrics":stub({Counter,Trend}),
  };
  const source=readFileSync(new URL("../verification/scrum295/k6-independent-entry.js",import.meta.url),"utf8");
  const module=new vm.SourceTextModule(source,{context});
  await module.link(name=>{assert.ok(modules[name],"Unexpected external import");return modules[name];});
  await module.evaluate();
  return {api:module.namespace,state,originalOptions,setup};
}
test("entry retains every original scenario/threshold and adds strict sign-in checks",async()=>{
  const {api,originalOptions}=await entry();
  assert.equal(api.options.scenarios,originalOptions.scenarios);
  for(const [key,values] of Object.entries(originalOptions.thresholds))
    for(const value of values)assert.ok(api.options.thresholds[key].includes(value));
  assert.ok(api.options.thresholds.sign_in_duration.includes("p(95)<1000"));
  assert.ok(api.options.thresholds["http_req_duration{phase:signin-password}"].includes("p(95)<1000"));
  assert.deepEqual(originalOptions.thresholds.sign_in_duration,["p(95)<3000"]);
});
test("entry keeps setup and original business callbacks; extra pacing never drops a parent call",async()=>{
  const {api,state,setup}=await entry();const data={fixture:true};
  assert.equal(api.setup,setup);assert.equal(api.setup(),"seed");
  api.parent(data);api.parent(data);api.driver(data);api.burst(data);
  assert.deepEqual(state.calls,["setup",["parent",data],["parent",data],["driver",data],["burst",data]]);
  assert.deepEqual(state.sleeps,[2,2]);
  assert.equal(state.metrics.scrum295_parent_actors.count,1);
  assert.equal(state.metrics.scrum295_burst_completed.count,1);
  assert.deepEqual(state.metrics.scrum295_burst_arrival_ms.samples,[234]);
});
test("summary counts parent/driver backend traffic and excludes aggregate/setup/stub/burst traffic",async()=>{
  const {api}=await entry();
  const metric=count=>({values:{count}});
  const input={setup_data:{tokens:["DO-NOT-PUBLISH"]},metrics:{
    "http_reqs":metric(99999),"http_reqs{phase:steady}":metric(9999),
    "http_reqs{phase:steady,scenario:parents}":metric(25000),
    "http_reqs{phase:steady,scenario:drivers}":metric(2400),
    scrum295_steady_elapsed_ms:{values:{max:600001}},scrum295_parent_actors:metric(260),scrum295_driver_actors:metric(40),
    scrum295_burst_completed:metric(100),scrum295_burst_arrival_ms:{values:{min:0,max:59400}},
  }};
  const rendered=api.handleSummary(input)["/work/results/scrum295-summary.json"], output=JSON.parse(rendered);
  assert.equal(output.independentMeasured.steadyBackendRequests,27400);
  assert.equal(output.independentMeasured.steadyElapsedMs,600001);
  assert.equal(output.independentMeasured.burstLastArrivalMs,59400);
  assert.equal(rendered.includes("DO-NOT-PUBLISH"),false);
  assert.ok(input.setup_data,"input evidence must not be mutated");
});
test("missing tagged traffic stays missing and cannot become a zero or aggregate success",async()=>{
  const {api}=await entry();
  const output=JSON.parse(api.handleSummary({metrics:{"http_reqs":{values:{count:27000}}}})["/work/results/scrum295-summary.json"]);
  assert.equal(output.independentMeasured.steadyBackendRequests,null);
});
