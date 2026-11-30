import { validateSituation } from '../../foresight/situation.ts';
import { lookAhead } from '../../foresight/lookahead.ts';
import type { CortexEngineResult } from '../cortexTypes.ts';

export type ForesightItemState = 'NOT_STARTED' | 'READY' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE' | 'VERIFIED';
export interface ForesightItem { readonly id: string; readonly capabilityId: string; readonly dependencies: readonly string[]; readonly reversibility: 'REVERSIBLE' | 'IRREVERSIBLE' | 'NOT_APPLICABLE'; readonly state: ForesightItemState; }
export interface ForesightHarmRule { readonly id: string; readonly severity: 'LOW' | 'MEDIUM' | 'HIGH'; readonly when: readonly { readonly item: string; readonly state: 'todo' | 'done' | 'blocked' }[]; }
export interface ForesightInput { readonly objectiveId: string; readonly items: readonly ForesightItem[]; readonly foundationFirstOrder?: readonly string[]; readonly costOf?: (capabilityId: string) => number | undefined; readonly harmWhen?: readonly ForesightHarmRule[]; readonly maxDepth?: number; readonly maxNodes?: number; }
export type ForesightStatus = 'PLAN_FOUND' | 'NO_PLAN' | 'SEARCH_LIMIT' | 'NOTHING_TO_DO' | 'TOO_LARGE';
export type ForesightCode = 'PLAN_FOUND' | 'NO_ROUTE' | 'NOTHING_TO_DO' | 'TOO_LARGE' | 'ORDER_AGREES' | 'ORDER_DIFFERS' | 'SEVERAL_ORDERS' | 'HARM_ROUTES_SEEN' | 'SEARCH_INCOMPLETE' | 'BLOCKED_ITEMS';
export interface ForesightAdvice { readonly status: ForesightStatus; readonly bestOrder: readonly string[]; readonly irreversibleOnBest: number; readonly costOnBest: number; readonly chainsConsidered: number; readonly goalChains: number; readonly harmChains: number; readonly nodes: number; readonly complete: boolean; readonly foundationAgreement: 'SAME' | 'DIFFERENT' | 'NOT_COMPARED'; readonly codes: readonly ForesightCode[]; }

const ITEM_STATES: Readonly<Record<string, true>> = { NOT_STARTED:true, READY:true, IN_PROGRESS:true, BLOCKED:true, DONE:true, VERIFIED:true };
const REVERSIBILITIES: Readonly<Record<string, true>> = { REVERSIBLE:true, IRREVERSIBLE:true, NOT_APPLICABLE:true };
const HARM_STATES: Readonly<Record<string, true>> = { todo:true, done:true, blocked:true };
const CODES: Readonly<Record<string, true>> = { PLAN_FOUND:true, NO_ROUTE:true, NOTHING_TO_DO:true, TOO_LARGE:true, ORDER_AGREES:true, ORDER_DIFFERS:true, SEVERAL_ORDERS:true, HARM_ROUTES_SEEN:true, SEARCH_INCOMPLETE:true, BLOCKED_ITEMS:true };
const MAX_ITEMS = 50;
const DEFAULT_COST = 1;
const DEFAULT_NODES = 5000;
const MAX_DEPTH = 8;
const MAX_NODES = 20000;
const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const fail = (error: string, message: string): CortexEngineResult<ForesightAdvice> => ({ ok:false, error, message });
const bad = (message: string): CortexEngineResult<ForesightAdvice> => fail('bad-input', message);
function empty(status: ForesightStatus, code: ForesightCode): ForesightAdvice {
 return { status, bestOrder:[], irreversibleOnBest:0,costOnBest:0,chainsConsidered:0,goalChains:0,harmChains:0,nodes:0,complete:true,foundationAgreement:'NOT_COMPARED',codes:[code] };
}
export function buildForesightAdvice(input: ForesightInput): CortexEngineResult<ForesightAdvice> {
 try {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return bad('Input must be an object.');
  if (typeof input.objectiveId !== 'string' || input.objectiveId.trim()==='' || input.objectiveId.length>100) return bad('Objective id must be nonblank and at most 100 characters.');
  if (!Array.isArray(input.items) || input.items.length<1 || input.items.length>MAX_ITEMS) return bad('Items must be an array of 1 to 50 entries.');
  const ids=new Set<string>();
  for (const item of input.items) {
   if (!item || typeof item!=='object' || typeof item.id!=='string' || item.id.trim()==='' || item.id.length>100 || ids.has(item.id)) return bad('Item ids must be unique, nonblank and at most 100 characters.');
   ids.add(item.id);
   if (typeof item.capabilityId!=='string' || item.capabilityId.trim()==='' || item.capabilityId.length>300) return bad('Capability ids must be nonblank and at most 300 characters.');
   if (!Array.isArray(item.dependencies) || item.dependencies.some((d:string)=>typeof d!=='string')) return bad('Dependencies must be an array of known ids.');
   if (!Object.prototype.hasOwnProperty.call(REVERSIBILITIES,item.reversibility) || !Object.prototype.hasOwnProperty.call(ITEM_STATES,item.state)) return bad('Item state or reversibility is invalid.');
  }
  for (const item of input.items) if (item.dependencies.some((d:string)=>!ids.has(d)||d===item.id)) return bad('Dependencies must name known items and cannot include the item itself.');
  if (input.foundationFirstOrder!==undefined && (!Array.isArray(input.foundationFirstOrder)||input.foundationFirstOrder.some(id=>typeof id!=='string'||!ids.has(id)))) return bad('Foundation order must contain known item ids.');
  const notDone=input.items.filter(i=>i.state!=='DONE'&&i.state!=='VERIFIED');
  if (notDone.length===0) return {ok:true,value:empty('NOTHING_TO_DO','NOTHING_TO_DO')};
  if (notDone.length>MAX_DEPTH) return {ok:true,value:empty('TOO_LARGE','TOO_LARGE')};
  if (input.maxDepth!==undefined && (!Number.isInteger(input.maxDepth)||input.maxDepth<1||input.maxDepth>MAX_DEPTH)) return bad('maxDepth must be an integer from 1 to 8.');
  if (input.maxNodes!==undefined && (!Number.isInteger(input.maxNodes)||input.maxNodes<1||input.maxNodes>MAX_NODES)) return bad('maxNodes must be an integer from 1 to 20000.');
  const depth=input.maxDepth??notDone.length, nodesLimit=input.maxNodes??DEFAULT_NODES;
  const costFn=input.costOf??(()=>DEFAULT_COST);
  const costs=new Map<string,number>();
  for(const i of notDone){const c=costFn(i.capabilityId); if(c===undefined) costs.set(i.capabilityId,DEFAULT_COST); else if(!Number.isInteger(c)||c<0||c>1000)return fail('bad-cost','Cost must be an integer from 0 to 1000 or undefined.'); else costs.set(i.capabilityId,c);}
  const itemsState:Record<string,string>={};
  // D56 fix: CORTEX's task graph also marks an item BLOCKED while it only waits for unfinished dependencies. Such an item is 'todo' (its dependency step comes first); only a BLOCKED item with every dependency already satisfied is blocked from outside.
  const waitsOnDependency=(i:ForesightItem):boolean=>i.dependencies.some((d:string)=>notDone.some((n)=>n.id===d));
  const blockedFromOutside=(i:ForesightItem):boolean=>i.state==='BLOCKED'&&!waitsOnDependency(i);
  for(const i of notDone)itemsState[i.id]=blockedFromOutside(i)?'blocked':'todo';
  const steps=notDone.map(i=>({id:i.id,label:i.capabilityId,needs:[{item:i.id,state:'todo'},...i.dependencies.filter((d:string)=>notDone.some((n)=>n.id===d)).map((item:string)=>({item,state:'done'}))],effects:[{item:i.id,state:'done'}],reversible:i.reversibility!=='IRREVERSIBLE',cost:costs.get(i.capabilityId)!,chance:{low:0,high:100,basis:'HYPOTHESIS' as const}}));
  const harms=(input.harmWhen??[]).map(h=>({id:h.id,severity:h.severity,when:h.when}));
  const sit=validateSituation({id:input.objectiveId,items:itemsState,rules:[],steps,goal:notDone.map(i=>({item:i.id,state:'done'})),harms,maxDepth:depth,maxNodes:nodesLimit});
  if(!sit.ok)return {ok:false,error:sit.error,message:sit.message};
  const search=lookAhead(sit.value);
  const best=search.best;
  const status:ForesightStatus=best?'PLAN_FOUND':search.complete?'NO_PLAN':'SEARCH_LIMIT';
  const goalChains=search.chains.filter(c=>c.outcome==='GOAL').length, harmChains=search.chains.filter(c=>c.outcome==='HARM').length;
  let foundationAgreement:'SAME'|'DIFFERENT'|'NOT_COMPARED'='NOT_COMPARED';
  if(status==='PLAN_FOUND'&&input.foundationFirstOrder!==undefined){const filtered=input.foundationFirstOrder.filter((id:string)=>notDone.some(i=>i.id===id)); foundationAgreement=best!==null&&filtered.length===best.steps.length&&filtered.every((id,index)=>id===best.steps[index])?'SAME':'DIFFERENT';}
  const codes:ForesightCode[]=[];
  if(status==='PLAN_FOUND')codes.push('PLAN_FOUND'); if(status==='NO_PLAN'||status==='SEARCH_LIMIT')codes.push('NO_ROUTE');
  if(foundationAgreement==='SAME')codes.push('ORDER_AGREES'); if(foundationAgreement==='DIFFERENT')codes.push('ORDER_DIFFERS');
  if(goalChains>=2)codes.push('SEVERAL_ORDERS'); if(harmChains>=1)codes.push('HARM_ROUTES_SEEN'); if(!search.complete)codes.push('SEARCH_INCOMPLETE');
  if(notDone.some(blockedFromOutside))codes.push('BLOCKED_ITEMS');
  codes.sort(compare);
  return {ok:true,value:{status,bestOrder:best?[...best.steps]:[],irreversibleOnBest:best?.irreversible??0,costOnBest:best?.cost??0,chainsConsidered:search.chains.length,goalChains,harmChains,nodes:search.nodes,complete:search.complete,foundationAgreement,codes}};
 } catch { return bad('Input validation or foresight evaluation failed without throwing.'); }
}
