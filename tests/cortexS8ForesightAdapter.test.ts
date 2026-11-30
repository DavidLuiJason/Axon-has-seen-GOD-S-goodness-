import { buildForesightAdvice, type ForesightInput, type ForesightItem } from '../src/brain/mind/cortex/adapters/cortexS8ForesightAdapter.ts';
import { buildTaskGraph, type TaskGraphInput, type WorkItemProposal } from '../src/brain/mind/cortex/taskGraph.ts';
import type { TraceEntry } from '../src/brain/mind/cortex/cortexTypes.ts';
let checks=0; const assert=(v:unknown,l:string):asserts v=>{checks++;if(!v)throw new Error('FAIL '+l);};
const items=(...x:ForesightItem[]):ForesightInput=>({objectiveId:'obj',items:x});
const it=(id:string,deps:string[]=[],rev:'REVERSIBLE'|'IRREVERSIBLE'|'NOT_APPLICABLE'='REVERSIBLE',state:ForesightItem['state']='NOT_STARTED'):ForesightItem=>({id,capabilityId:id,dependencies:deps,reversibility:rev,state});
const trace=(id:string):TraceEntry=>({id,stage:'INPUT',code:'TASK_ITEM',sourceRef:id,evidence:'OBSERVED'});
const success=(id:string,targetRef:string,expected:boolean=true)=>({id,targetRef,operator:'EQUALS' as const,expected,trace:trace('s-'+id)});
const proposal=(id:string,deps:string[],cap:string,output:string):WorkItemProposal=>({id,parentId:null,clauseRef:'c',inputs:[],outputs:[output],dependencies:deps,acceptanceTest:success(id,output),capabilityId:cap,reversibility:'REVERSIBLE',reportedState:'NOT_STARTED',startable:true,foundationRank:0,trace:trace(id)});
function main(){
 let r=buildForesightAdvice({...items(it('A'),it('B',['A'],'IRREVERSIBLE'),it('C',['A'])),foundationFirstOrder:['A','B','C']});
 assert(r.ok&&r.value.bestOrder.join(',')==='A,B,C'&&r.value.goalChains===2&&r.value.foundationAgreement==='SAME','case1');
 r=buildForesightAdvice(items(it('A',[],'IRREVERSIBLE'),it('B'))); assert(r.ok&&r.value.bestOrder.join(',')==='A,B'&&r.value.irreversibleOnBest===1,'case2');
 r=buildForesightAdvice(items(it('A',['B']),it('B',['A']))); assert(r.ok&&r.value.status==='NO_PLAN'&&r.value.nodes===0,'cycle');
 r=buildForesightAdvice(items(it('A',[],'REVERSIBLE','DONE'),it('B',['A']),it('C',['B']))); assert(r.ok&&r.value.bestOrder.join(',')==='B,C','done dependency');
 r=buildForesightAdvice(items(it('A',[],'REVERSIBLE','BLOCKED'),it('B',['A']))); assert(r.ok&&r.value.status==='NO_PLAN'&&r.value.codes.includes('BLOCKED_ITEMS'),'blocked');
 r=buildForesightAdvice({...items(it('I1'),it('I2'),it('I3')),maxNodes:200}); assert(r.ok&&r.value.goalChains===6&&r.value.nodes===15&&r.value.complete,'3 independent');
 r=buildForesightAdvice(items(it('A',[],'REVERSIBLE','DONE'))); assert(r.ok&&r.value.status==='NOTHING_TO_DO','nothing');
 r=buildForesightAdvice(items(...Array.from({length:9},(_,i)=>it('X'+i)))); assert(r.ok&&r.value.status==='TOO_LARGE','large');
 r=buildForesightAdvice({...items(it('A'),it('B')),harmWhen:[{id:'harm',severity:'HIGH',when:[{item:'A',state:'done'},{item:'B',state:'done'}]}]}); assert(r.ok&&r.value.harmChains>=1&&r.value.codes.includes('HARM_ROUTES_SEEN'),'harm');
 r=buildForesightAdvice({...items(it('A'),it('B')),foundationFirstOrder:['B','A']}); assert(r.ok&&r.value.foundationAgreement==='DIFFERENT','diff');
 const frozen=Object.freeze({objectiveId:'o',items:Object.freeze([Object.freeze(it('x'))])}); const a=buildForesightAdvice(frozen as ForesightInput),b=buildForesightAdvice(frozen as ForesightInput); assert(JSON.stringify(a)===JSON.stringify(b),'purity');
 const badInputs:unknown[]=[null,{}, {objectiveId:' ',items:[it('a')]},{objectiveId:'o',items:[]},{objectiveId:'o',items:[it('a'),it('a')]},{objectiveId:'o',items:[{...it('a'),capabilityId:''}]},{objectiveId:'o',items:[{...it('a'),dependencies:['z']}]},{objectiveId:'o',items:[{...it('a'),dependencies:['a']}]},{objectiveId:'o',items:[{...it('a'),state:'BOGUS'}]},{objectiveId:'o',items:[{...it('a'),reversibility:'BOGUS'}]},{objectiveId:'o',items:[it('a')],foundationFirstOrder:['z']},{objectiveId:'o',items:[it('a')],maxDepth:0},{objectiveId:'o',items:[it('a')],maxNodes:0}];
 for(const v of badInputs){const q=buildForesightAdvice(v as ForesightInput);assert(!q.ok,'validation rejection');}
 r=buildForesightAdvice({...items(it('a')),costOf:()=>-1}); assert(!r.ok&&r.error==='bad-cost','bad cost');
 r=buildForesightAdvice({...items(it('a')),costOf:()=>undefined}); assert(r.ok&&r.value.costOnBest===1,'default cost');
 const taskInput:TaskGraphInput={objectiveId:'objective-1',objectiveRef:'ref',clauseRefs:['c'],successTest:success('overall','final'),constraintRefs:[],maxSteps:3,workItems:[proposal('A',[],'a','a.out'),proposal('B',['A'],'b','final')] ,trace:trace('graph')};
 const graph=buildTaskGraph(taskInput); assert(graph.ok,'graph build');
 if(graph.ok){const mapped=graph.value.items.map(i=>it(i.id,[...i.dependencies],i.reversibility==='IRREVERSIBLE'?'IRREVERSIBLE':'REVERSIBLE',i.state));const integ=buildForesightAdvice({objectiveId:graph.value.objectiveId,items:mapped,foundationFirstOrder:graph.value.foundationFirstOrder});assert(integ.ok&&integ.value.status==='PLAN_FOUND'&&!integ.value.codes.includes('BLOCKED_ITEMS'),'integration: a graph item that only waits on a dependency is plannable (D56 fix)');}
 console.log('CORTEX S8 adapter passed '+checks+' checks');
}
main();
