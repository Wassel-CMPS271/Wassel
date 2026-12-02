import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {assessLoadBudget,configuredAuthDailyCap} from "./scrum295-load-budget.mjs";
test("full school run is explicitly blocked by120 versus400 sends",()=>{
 const r=assessLoadBudget({mode:"full",dailyCap:120});assert.equal(r.result,"BLOCKED");assert.equal(r.needed,400);assert.equal(r.available,120);
});
test("targeted100-sign-in verification fits a fresh default budget without claiming300 users",()=>{
 const r=assessLoadBudget({mode:"burst",dailyCap:120});assert.equal(r.result,"ALLOW_ISOLATED_TEST");assert.equal(r.setupEmails,0);assert.equal(r.needed,100);
});
test("prior usage cannot be ignored to permit another burst",()=>assert.equal(assessLoadBudget({mode:"burst",dailyCap:120,usedEmails:21}).result,"BLOCKED"));
test("budget boundary and unknown scopes are fail-closed",()=>{
 assert.equal(assessLoadBudget({mode:"full",dailyCap:400}).result,"ALLOW_ISOLATED_TEST");
 assert.equal(assessLoadBudget({mode:"full",dailyCap:399}).result,"BLOCKED");
 for(const v of [NaN,-1,"120"])assert.throws(()=>assessLoadBudget({mode:"burst",dailyCap:v}));
 assert.throws(()=>assessLoadBudget({mode:"invented",dailyCap:500}));
});
test("capture reads the actual source default, not a hardcoded120",()=>{
 assert.equal(configuredAuthDailyCap('daily-cap: ${AUTH_EMAIL_DAILY_CAP:120}'),120);
 assert.equal(configuredAuthDailyCap('daily-cap: ${AUTH_EMAIL_DAILY_CAP:400}'),400);
 for(const text of ["",'${AUTH_EMAIL_DAILY_CAP:0}','${AUTH_EMAIL_DAILY_CAP:120} ${AUTH_EMAIL_DAILY_CAP:400}'])assert.throws(()=>configuredAuthDailyCap(text));
 assert.throws(()=>configuredAuthDailyCap('${AUTH_EMAIL_DAILY_CAP:120}','daily-cap: 5000'));
});
test("current deployment-source budget is inspected without sending mail",()=>{
 const base=new URL("../backend/src/main/resources/application.yml",import.meta.url);
 const staging=new URL("../backend/src/main/resources/application-staging.yml",import.meta.url);
 const cap=configuredAuthDailyCap(readFileSync(base,"utf8"),readFileSync(staging,"utf8"));
 assert.equal(cap,120);assert.equal(assessLoadBudget({mode:"full",dailyCap:cap}).result,"BLOCKED");
});
