import test from 'node:test';
import assert from 'node:assert/strict';
import {assessSourceExpression,PhotoExpressionRepairError,isCurrentSourceExpressionAssessment} from '../src/source-expression.js';
import {hasCurrentNeutralAnalysis,isSourceMetadata,type SourceMetadata} from '../../../apps/desktop/shared.js';

const categories=(left:number,right:number,jaw:number)=>[
 {categoryName:'mouthSmileLeft',score:left},{categoryName:'mouthSmileRight',score:right},{categoryName:'jawOpen',score:jaw},
];
const source:SourceMetadata={source_id:'photo-fixture',source_sha256:'a'.repeat(64),canonical:{width:320,height:180}};

test('strong bilateral smile and open mouth route to primary portrait repair without changing source data',()=>{
 const input=categories(.82,.74,.03),before=structuredClone(input),smile=assessSourceExpression(input);
 assert.deepEqual(input,before);assert.deepEqual(smile.reasons,['smile']);assert.equal(smile.requiresRepair,true);
 const open=assessSourceExpression(categories(.02,.04,.4));assert.deepEqual(open.reasons,['open-mouth']);
 const both=assessSourceExpression(categories(.5,.25,.25));assert.deepEqual(both.reasons,['smile','open-mouth']);
 const error=new PhotoExpressionRepairError(both);assert.match(error.message,/主要人像修復/);assert.match(error.message,/模型可能判錯/);
 assert.match(error.message,/複製修正指令/);assert.equal(error.assessment,both);
});

test('weak signals remain unflagged guidance rather than a neutral quality certificate',()=>{
 const review=assessSourceExpression(categories(.35,.27,.07));assert.equal(review.requiresRepair,false);
 assert.deepEqual(review.reasons,[]);assert.equal(review.policyVersion,1);
 assert.equal(Object.hasOwn(review,'neutralAccepted'),false);assert.equal(Object.hasOwn(review,'identityVerified'),false);
 assert.equal(assessSourceExpression(categories(.9,.1,.04)).requiresRepair,false);
});

test('missing duplicate nonfinite or out-of-range model scores do not silently pass',()=>{
 for(const input of [[],categories(.1,.1,NaN),categories(2,.1,.02),categories(.1,-.2,.02),[...categories(.1,.1,.02),{categoryName:'jawOpen',score:.02}]])
  assert.throws(()=>assessSourceExpression(input),/本機表情分析資料不完整/);
});

test('old cache and another source cannot reuse the current expression analysis',()=>{
 assert.equal(hasCurrentNeutralAnalysis({source}),false);
 const assessment=assessSourceExpression(categories(.1,.12,.02));
 const reviewed={source,neutralAnalysis:{source_sha256:source.source_sha256,assessment}};
 assert.equal(hasCurrentNeutralAnalysis(reviewed),true);
 assert.equal(hasCurrentNeutralAnalysis({...reviewed,source:{...source,source_sha256:'b'.repeat(64)}}),false);
 assert.equal(hasCurrentNeutralAnalysis({...reviewed,neutralAnalysis:{...reviewed.neutralAnalysis,assessment:{...assessment,policyVersion:0 as 1}}}),false);
 assert.equal(hasCurrentNeutralAnalysis({...reviewed,neutralAnalysis:{...reviewed.neutralAnalysis,assessment:assessSourceExpression(categories(.8,.8,.02))}}),false);
 assert.equal(hasCurrentNeutralAnalysis({...reviewed,neutralAnalysis:{...reviewed.neutralAnalysis,assessment:{...assessment,jawOpen:NaN}}}),false);
});

test('repaired portrait uses its own analysis while preserving its original work-package lineage',()=>{
 const repaired={...source,source_id:'photo-repaired',source_sha256:'b'.repeat(64)};
 const document={source:repaired,derivedFrom:structuredClone(source),neutralAnalysis:{source_sha256:repaired.source_sha256,assessment:assessSourceExpression(categories(.06,.08,.01))}};
 assert.equal(hasCurrentNeutralAnalysis(document),true);assert.deepEqual(document.derivedFrom,source);
 assert.notEqual(document.source.source_sha256,document.derivedFrom.source_sha256);
 assert.equal(isSourceMetadata(document.derivedFrom),true);assert.equal(isSourceMetadata({...source,source_sha256:'bad'}),false);
 assert.equal(isSourceMetadata({...source,canonical:{width:-1,height:180}}),false);
});


test('persisted flags and reason arrays cannot hide strong scores or contradict the current policy',()=>{
 const weak=assessSourceExpression(categories(.1,.12,.02));
 const permits=(assessment:unknown)=>hasCurrentNeutralAnalysis(JSON.parse(JSON.stringify({source,neutralAnalysis:{source_sha256:source.source_sha256,assessment}})));
 assert.equal(permits(weak),true);
 for(const scores of [{smileLeft:.9,smileRight:.9,jawOpen:.02},{smileLeft:.1,smileRight:.1,jawOpen:.4}]){
  const inconsistent={...weak,...scores};
  assert.equal(isCurrentSourceExpressionAssessment(inconsistent),false);
  assert.equal(permits(inconsistent),false);
 }
 for(const inconsistent of [{...weak,requiresRepair:true},{...weak,reasons:['smile']},{...weak,reasons:['unknown']}]){
  assert.equal(isCurrentSourceExpressionAssessment(inconsistent),false);
  assert.equal(permits(inconsistent),false);
 }
 const both=assessSourceExpression(categories(.8,.7,.3));
 assert.equal(isCurrentSourceExpressionAssessment(both),true);
 assert.equal(permits(both),false);
 assert.equal(isCurrentSourceExpressionAssessment({...both,reasons:['open-mouth','smile']}),false);
 assert.equal(isCurrentSourceExpressionAssessment({...both,reasons:['smile','smile']}),false);
});
