import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {inspectProjectPolicy} from "./scrum295-project-policy.mjs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const fixture=()=>({baseline:JSON.parse(read("verification/scrum295/coverage-baseline.json")),pom:read("backend/pom.xml"),vitest:read("frontend/vitest.config.mts"),quality:read("docs/quality/README.md")});
test("native project gates meet the actual frozen baseline and documented floors",()=>assert.equal(inspectProjectPolicy(fixture()).pass,true));
test("original94.70 rounding defect remains rejected by the actual project auditor",()=>{
 const f=fixture();f.pom=f.pom.replace("<minimum>0.9472</minimum>","<minimum>0.947</minimum>");assert.throws(()=>inspectProjectPolicy(f),/rounded down/);
});
test("frontend floor cannot be reduced even if still above displayed baseline minus two",()=>{
 const f=fixture();f.vitest=f.vitest.replace("lines: 86.6","lines: 86.59");assert.throws(()=>inspectProjectPolicy(f),/lowered/);
});
test("changing Day1 counters or frozen floors cannot justify a lower gate",()=>{
 for(const edit of [f=>f.baseline.backend.covered--,f=>f.baseline.backend.baseline=96.7,f=>f.baseline.frontend.lockedFloor=86.58]){const f=fixture();edit(f);assert.throws(()=>inspectProjectPolicy(f));}
});
test("documented/native mismatch fails even when the actual gate is strict enough",()=>{
 const f=fixture();f.quality=f.quality.replace("| 94.72% |","| 94.7% |");assert.throws(()=>inspectProjectPolicy(f),/differ/);
});
test("missing native check and a different counter cannot stand in for line coverage",()=>{
 for(const mutate of [p=>p.replace("<id>check</id>","<id>disabled</id>"),p=>p.replace("<counter>LINE</counter>","<counter>BRANCH</counter>")]){const f=fixture();f.pom=mutate(f.pom);assert.throws(()=>inspectProjectPolicy(f));}
});
