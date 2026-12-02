import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function inspectProjectPolicy({ baseline, pom, vitest, quality }) {
  assert.equal(baseline.date, "2026-11-22", "Day 1 must remain frozen");
  for (const [name, covered, total, percent, floor] of [
    ["backend",3331,3444,96.72,94.72], ["frontend",3763,4248,88.58,86.6],
  ]) {
    const row=baseline[name];
    assert.equal(row?.covered,covered,"Frozen "+name+" numerator changed");
    assert.equal(row?.total,total,"Frozen "+name+" denominator changed");
    assert.equal(row?.baseline,percent,"Frozen "+name+" baseline changed");
    assert.equal(row?.lockedFloor,floor,"Locked "+name+" minimum changed");
  }
  const checks=[...pom.matchAll(/<execution>\s*<id>check<\/id>([\s\S]*?)<\/execution>/g)];
  assert.equal(checks.length,1,"Exactly one native JaCoCo check is required");
  assert.match(checks[0][1],/<goal>check<\/goal>/);
  const limits=[...checks[0][1].matchAll(/<limit>([\s\S]*?)<\/limit>/g)]
    .filter(x=>/<counter>LINE<\/counter>/.test(x[1]) && /<value>COVEREDRATIO<\/value>/.test(x[1]));
  assert.equal(limits.length,1,"One native line-covered-ratio floor is required");
  const ratio=Number(/<minimum>([0-9.]+)<\/minimum>/.exec(limits[0][1])?.[1]);
  const front=Number(/thresholds:\s*\{\s*lines:\s*([0-9.]+)/.exec(vitest)?.[1]);
  const results=[];
  for(const [name,floor] of [["backend",ratio*100],["frontend",front]]) {
    assert.ok(Number.isFinite(floor),"Missing native "+name+" floor");
    assert.ok(floor>=baseline[name].lockedFloor,"Native "+name+" floor was lowered or rounded down");
    assert.ok(floor>=baseline[name].baseline-2,"Native "+name+" floor violates two-point policy");
    const label=name==="backend"?"Backend":"Front end";
    const row=quality.split(/\r?\n/).find(line=>line.startsWith("| "+label+" |"));
    assert.ok(row,"Missing documented "+name+" floor");
    const documented=Number(row.split("|")[3].trim().replace("%",""));
    assert.equal(documented,floor,"Documented and native "+name+" floors differ");
    results.push({name,baseline:baseline[name].baseline,floor});
  }
  return {pass:true,results};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const read=path=>readFileSync(path,"utf8");
  const result=inspectProjectPolicy({baseline:JSON.parse(read("verification/scrum295/coverage-baseline.json")),pom:read("backend/pom.xml"),vitest:read("frontend/vitest.config.mts"),quality:read("docs/quality/README.md")});
  console.log(JSON.stringify(result));
}
