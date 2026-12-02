import assert from "node:assert/strict";

export function configuredAuthDailyCap(applicationYaml, stagingYaml = "") {
  const rows=[...applicationYaml.matchAll(/\$\{AUTH_EMAIL_DAILY_CAP:([0-9]+)\}/g)];
  assert.equal(rows.length,1,"Exactly one source default for the auth-email daily cap is required");
  assert.ok(!/daily-cap|AUTH_EMAIL_DAILY_CAP/.test(stagingYaml),"Review a staging quota override before claiming the source default");
  const cap=Number(rows[0][1]);
  assert.ok(Number.isSafeInteger(cap)&&cap>0,"Invalid source auth-email daily cap");
  return cap;
}

export function assessLoadBudget({mode,dailyCap,usedEmails=0}) {
  assert.ok(["full","burst"].includes(mode),"Unknown load scope");
  assert.ok(Number.isSafeInteger(dailyCap)&&dailyCap>0,"Invalid daily cap");
  assert.ok(Number.isSafeInteger(usedEmails)&&usedEmails>=0,"Invalid existing email count");
  const setupEmails=mode==="full"?260+40:0,burstEmails=100;
  const needed=setupEmails+burstEmails,available=Math.max(0,dailyCap-usedEmails);
  return {mode,dailyCap,usedEmails,setupEmails,burstEmails,needed,available,
    result:available>=needed?"ALLOW_ISOLATED_TEST":"BLOCKED",
    reason:available>=needed?null:"Default auth-email budget cannot authenticate this workload; do not override quotas or bypass real2FA to claim acceptance."};
}
