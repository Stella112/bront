// Captures real footage for the BRONT demo video: QoreChain explorer pages (Diana testnet) for the transactions the video
// cites, and the live BRONT app pages. Records element boxes so the motion layer can zoom onto exact rows.
//   node capture.mjs            (writes shots/*.jpg + shots/index.json)
import { chromium } from "playwright-core";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";

const SITE = "https://bront.38-49-209-149.sslip.io";
const EXPLORER = (h) => `https://explore.qore.network/tx/${h}?network=testnet`;
// [id, cosmos hash, EVM hash or "" for native, expected]   (sources: evidence/claims.json, evidence/*.jsonl, CometBFT tx_search)
export const TXS = [
  ["drain", "F66A9CCF799C29A8FC1B05CA9371E9B9C3073BC513BB00E1C179DD98179C257D", "0x5e49bb6c944cd3edf043c217d318a5619f93fca0fa63e2561b2cc186f0a9487b", "success"],
  ["pqrefuse", "87B7EE337F18C0F010CC36B83DFA364FC7D305692C786D566EB5F0FF8E089E35", "0xcd93f5ba7d8e9d60b6a4192ba531751d7ccd0926c595ce7785ade8f8d74437f1", "InvalidPQSignature"],
  ["qday", "2281CAEA5A56E4B8397A308EFB23EF3EFC4E88D9526B2D9CD52E2E8BD535320A", "0x05ca4bc1834bd44fb083b29f47fd2d19b85116671a5e34651f5d6f027f469bcd", "WrongKeyHash"],
  ["receipt", "AA190E5C8815A1FEA6C515F0872DF6BDF433B1590C6D1E0699C39E93A5D9BB50", "0xa3be628a3f1b5c7bffb1a96024ddeaa4da10cc73ca50fb799fcfa29948036b50", "success"],
  ["approveM", "7680C7721A0DFA7E2796168F8320DE572C19E613336549478644D59B9C7AC2CE", "0x446517a42889aaeb1b3fae7ec898471c7a4d866b22f5133a43f4c54d0928cfd9", "success"],
  ["approveA", "CF7C226CF58057200320A7ADA2CD17A45F1FB7597BAE0365E543C86768983D03", "0x231cbd2ad2a8008c923092b3dd709b52711ec01749c54c6e867f1d272ed7c651", "success"],
  ["noquorum", "4F6018962F555E569FCDEF679C787FA5BC915180F0115DFCA07CAF5D176F5D55", "0x5997ab5a3ed85a92174320161f385a61cd0817cd1fabb1e6cc4ee0cb5aa44046", "NoQuorum"],
  ["rollback", "1B8C31047966971759BED6F1B328B35B949D5B78E506088249EC6A3C87C78D43", "0x08698f9e036f40ff6b7b28d784032b754a2f2bed1e3d67c02d462f297c929f33", "VersionRollback"],
  ["replay", "E7CDA1828E5CA43A6324EAF3902A7F1F3D4276A92EC47A46E81E15C80A712AD0", "0xc1815ecbb8c9b89bf0201f5c04dd71a843ccb40711e6e122c6073c0d18549a42", "ChallengeUsed"],
  ["unapproved", "82BEA635C422C3FB103CA1833DEDAAAA0AA30264A303E6262E88EA12AAFEA0CC", "0x348a8391b19b1580532a5593fd24c95ea3140a0b73c0276095aa769843d8254e", "FirmwareNotApproved"],
  ["recallM", "0E956DE0768C47A727E731C88B27AA209920977F8BB366D4F6869A3F3FD4A5CF", "0x660b0b3e200d39292b1d1b6dab2682de1d6b46bc16a0a9e1ada1794153fe876a", "success"],
  ["recallA", "F6E787955B1864907B5AAB4A70C91EF6F7159117D898D1A6270414B68A0BA888", "0x8c5cf42074e4b9bb1271157706346e97ff395ad13972fe8e9cee381799e62e66", "success"],
  ["recalled", "C0847472DB78CB223F37336C5BD6851AC16F049365EFDFDD0972572E91B8B20A", "0x22a311fd3c9a286711fa85a795c9c655237a603083265c17df2b9961cf302a4e", "ReleaseRecalled"],
  ["publishFix", "4421D38392184B87A0EFE4B697694A59EB1E41553E8BA79EAA3E28520002CB23", "0x96f5eff9f0d6475d3b13befbf42714e3d9951db279415bd0d74221a278782ee8", "success"],
  ["ackFix", "2B3776C8D58044A1175475153F3933053FBCDC457936B1E8AF714E28DD4AD3C4", "0x94d2c629ecca59555d4e8537214b918c668140e0196a24a36047a554c03f4dbf", "success"],
  ["provider", "9D7F9CD932FBDE2313909463F17DAD9459ED66B52F2CCCC8EB570ABD37819AB0", "0x5d41bf04889e266bebf3a8a83ffe976bc7bc970b6319d8fc4b558a5421575455", "ProviderNotTrusted"],
  ["reclaim", "5BBDA67B57B1BA2492B9CA6CD4361124C0F756C985166EEF4AB0F9E6235BD73E", "", "success"],
  ["overcap", "594F7F9D4FEF7B141F841C9E4E9D2E24C01D5491FB6BCEA8D5609C26CD4CBDF2", "0xd104d93781bdd7f303673e5a8361b99f801aecf9c30a0303ad10abd602458ec0", "OverDailyCap"],
  ["revoked", "75021C5DE28C734C7CAC0EB3D596B795FC8275B877065AE86BFAA79A14FEEF4E", "0x8ad8fc8a3d2349be4299e2a14a6a79ec8ae6ef1276aed5ee97aaf7a2cb4e2307", "MachineRevoked"],
  ["anchor", "4D80E7DD2B90AAACA735C72DD3DD7C2ED43737927FEDDD2478A5211FA85DAE59", "", "native"],
  ["slash", "F3DC5C0512EDAC3953B77C8A7632AFCC7B5CD8DCCCE9C819C86894A756C99F77", "0x6c7ddea307a5b476ac59963602f14599c5f4a1f01e24eeda0a599a515a600e92", "success"],
  ["journal", "41B0D7ED5E1FB8EF4B64CFC2A72F6155827BDE68B872A18D2CBE3B8E0CCCF63C", "0x2f5b0a343187d3b8b75164045866507a90c6e21a6c927fa650b396c48623a591", "success"],
];
const PAGES = [
  ["dashboard", "/dashboard"], ["fleet", "/fleet"], ["services", "/services"], ["security", "/security"], ["rollup", "/rollup"],
  ["maker", "/maker"], ["proof", "/proof"], ["industries", "/industries"], ["lab", "/lab"], ["insurer", "/insurer"],
  ["verifyRefusal", "/verify?tx=0x5997ab5a3ed85a92174320161f385a61cd0817cd1fabb1e6cc4ee0cb5aa44046"],
  ["verifyPay", "/verify?tx=0xa3be628a3f1b5c7bffb1a96024ddeaa4da10cc73ca50fb799fcfa29948036b50"],
  ["verifyNative", "/verify?tx=4D80E7DD2B90AAACA735C72DD3DD7C2ED43737927FEDDD2478A5211FA85DAE59"],
];
const only = process.argv[2];
mkdirSync("shots", { recursive: true });
const index = existsSync("shots/index.json") ? JSON.parse(readFileSync("shots/index.json", "utf8")) : {};
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });

async function boxOf(p, text, nth = 0, exact = true) {
  const loc = p.getByText(text, { exact });
  const n = await loc.count();
  if (!n) return null;
  const bb = await loc.nth(nth < 0 ? n + nth : nth).boundingBox();
  return bb ? { x: bb.x, y: bb.y + (await p.evaluate(() => window.scrollY)), w: bb.width, h: bb.height } : null;
}

for (const [id, cos, evm, expect] of TXS) {
  if (only && only !== id && only !== "tx") continue;
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  try {
    await p.goto(EXPLORER(cos), { waitUntil: "networkidle", timeout: 90000 });
    await p.getByText("Status", { exact: true }).first().waitFor({ timeout: 60000 });
    const ev = p.getByText(/Events \(\d+\)/);
    if (await ev.count()) { await ev.first().click(); await p.waitForTimeout(1200); }
    await p.evaluate(() => window.scrollTo(0, 0));
    const boxes = {
      hash: await boxOf(p, "Hash"),
      status: await boxOf(p, "Status"),
      sigsec: await boxOf(p, "Signature security", 0, false),
      failed: await boxOf(p, "ethereumTxFailed", -1),
      evmhash: await boxOf(p, "ethereumTxHash", -1),
      recipient: await boxOf(p, "recipient", -1),
      events: await boxOf(p, (await ev.count()) ? (await ev.first().innerText()) : "Events"),
    };
    const footTop = await p.evaluate(() => { const f = document.querySelector("footer"); return f ? f.getBoundingClientRect().top + window.scrollY : document.documentElement.scrollHeight; });
    const sh = await p.evaluate(() => document.documentElement.scrollHeight);
    const height = Math.min(Math.max(Math.floor(footTop - 20), sh - 440), 6000);
    const body = await p.innerText("body");
    await p.screenshot({ path: `shots/tx-${id}.jpg`, type: "jpeg", quality: 90, fullPage: true, clip: { x: 0, y: 0, width: 1440, height } });
    index[`tx-${id}`] = { file: `tx-${id}.jpg`, w: 1440, h: height, scale: 1.5, cosmos: cos, evm, expect, boxes,
      quantumSafe: /quantum-safe/i.test(body) && !/not quantum-safe/i.test(body), failedText: /execution reverted/.test(body) };
    console.log("tx", id, height, Object.entries(boxes).filter(([, v]) => v).map(([k]) => k).join(","), /execution reverted/.test(body) ? "REVERTED" : "", index[`tx-${id}`].quantumSafe ? "PQ" : "");
  } catch (e) { console.log("FAIL tx", id, String(e).slice(0, 200)); }
  await p.close();
}

for (const [id, path] of PAGES) {
  if (only && only !== id && only !== "pages") continue;
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.25 });
  try {
    await p.goto(SITE + path, { waitUntil: "networkidle", timeout: 90000 }).catch(() => {});
    await p.waitForTimeout(id.startsWith("verify") ? 25000 : 9000);
    const h = Math.min(await p.evaluate(() => document.documentElement.scrollHeight), 5000);
    await p.screenshot({ path: `shots/page-${id}.jpg`, type: "jpeg", quality: 90, fullPage: true, clip: { x: 0, y: 0, width: 1600, height: h } });
    index[`page-${id}`] = { file: `page-${id}.jpg`, w: 1600, h, scale: 1.25 };
    console.log("page", id, h);
  } catch (e) { console.log("FAIL page", id, String(e).slice(0, 200)); }
  await p.close();
}
if (!only || only === "machine") {
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await p.goto(SITE + "/machine", { waitUntil: "networkidle", timeout: 90000 }).catch(() => {});
  await p.waitForTimeout(6000);
  await p.screenshot({ path: "shots/page-machine.jpg", type: "jpeg", quality: 90 });
  index["page-machine"] = { file: "page-machine.jpg", w: 390, h: 844, scale: 3 };
  console.log("page machine");
}
writeFileSync("shots/index.json", JSON.stringify(index, null, 1));
await b.close();
