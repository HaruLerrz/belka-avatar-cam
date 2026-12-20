/** Focused source-renderer proof: role-specific prompt buttons, no clipboard or model execution. */
module.exports=async function runLayerPrompts({win,js,wait,click,check,evidence,observations,sceneStorage,sha,originalSha}){
 evidence.kind='hidden-role-specific-layer-prompts';
 await wait('window.__sceneFrame&&window.__bodyUiState().documentHash&&!window.__bodyUiState().preparing');
 await click('select-photo');await wait('window.__sceneFrame().workflow?.stage==="scene"&&!window.__bodyUiState().repairBusy');
 const roleButtonsVisible='["copy-person-instructions","copy-room-instructions"].every(id=>{const b=document.getElementById(id);return b&&!b.hidden&&!b.closest("[hidden]")&&getComputedStyle(b).display!=="none"&&!b.disabled})';
 check('Stage one hides both split-role buttons and keeps its single scene prompt',await js('["copy-person-instructions","copy-room-instructions"].every(id=>{const b=document.getElementById(id);return b&&(b.hidden||b.closest("[hidden]")||getComputedStyle(b).display==="none")})&&!document.getElementById("copy-instructions").hidden')&&observations.prompts.length===0);
 await js('window.__bodyBridge.setResultKind("scene")');await click('import-package');await wait('window.__sceneFrame().draft?.role==="scene-confirm"&&!document.getElementById("framing-apply").disabled');await click('framing-apply');await wait('window.__sceneFrame().workflow?.stage==="layers"&&!window.__bodyUiState().repairBusy');
 const draft=await sceneStorage.loadWorkflow(),approved=await sceneStorage.get(draft.approvedSceneId);
 check('Stage two enables two role buttons and hides the combined copy action',await js(roleButtonsVisible+'&&document.getElementById("copy-instructions").hidden'));
 check('Both operations are bound to the unchanged approved full scene',approved.kind==='photo'&&sha(approved.photoPng)===originalSha&&observations.motions.length===0);
 const person=await js('window.belka.getBodyLayerInstructions("person")'),room=await js('window.belka.getBodyLayerInstructions("room")');
 check('Person operation requests exactly one real-alpha image with tool-level transparency',person.includes('本次只產出一張真正透明人物 PNG，不產空房間圖')&&person.includes('獨立呼叫影像編輯工具並啟用透明背景輸出')&&person.includes('純色底不是完成品')&&!person.includes('每個像素都必須不透明'));
 check('Room operation requests exactly one opaque empty room and keeps its furniture',room.includes('本次只產出一張完整不透明空房間 PNG，不產人物圖')&&room.includes('每個像素都必須不透明')&&room.includes('不能再生成任何人物')&&room.includes('家具與其他房間物件全部保留在原位置')&&!room.includes('純色底'));
 for(const role of ['person','room']){
  const before=observations.prompts.filter(p=>p.operation==='copy').length;await click('copy-'+role+'-instructions');await wait('window.__bodyBridge.state().calls.some(c=>c.name==="copyBodyLayerInstructions"&&c.role==='+JSON.stringify(role)+')');
  const until=Date.now()+5000;while(observations.prompts.filter(p=>p.operation==='copy').length===before){if(Date.now()>until)throw Error('Role copy bridge timeout');await new Promise(r=>setTimeout(r,20));}
  const copied=observations.prompts.filter(p=>p.operation==='copy').at(-1),expected=role==='person'?person:room;
  check('Click '+role+' copies only its correct role text and approved source',copied.role===role&&copied.sourceSha256===originalSha&&copied.textSha256===sha(Buffer.from(expected))&&copied.clipboard===false);
 }
 check('Both role texts and UI keep the final pair import contract', [person,room].every(s=>s.includes('最後仍須將真正透明人物 PNG 與完整不透明空房間 PNG 一起匯入程式')&&!/json|schema|source_id|source_sha|canonical|\bhash\b/i.test(s))&&await js('(()=>{const s=document.getElementById("ai-step-help").textContent+document.getElementById("ai-import-help").textContent;return /兩張.*一起|一起.*兩張/.test(s)&&s.includes("人物")&&s.includes("房間")})()'));
 check('Prompt copies do not generate, import or alter the approved scene',observations.motions.length===0&&(await sceneStorage.loadWorkflow()).approvedSceneId===draft.approvedSceneId&&sha((await sceneStorage.get(draft.approvedSceneId)).photoPng)===originalSha&&!(evidence.modelRequestAttempts??[]).length);
 evidence.scope='Focused current renderer-source snapshot and actual production role prompt functions with a mock clipboard/bridge. Existing public approved scene only. Verifies role visibility, one-output text, correct button dispatch and final pair guidance; no OS clipboard, photo analysis, neural/model/network/physical-camera execution or AI-output quality claim.';
};
