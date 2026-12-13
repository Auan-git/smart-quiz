import assert from 'node:assert/strict';
import {grab} from './tests/source.mjs';
import vm from 'node:vm';

const ctx = vm.createContext({});
vm.runInContext(grab('summarizeProgress') + '\n' + grab('filterChapters'),ctx);
const state = {
  answers: {a:0,b:1,c:-2,d:[1,2]}, correct: {a:true,b:true,c:false,d:true}, starred:{a:true}
};
const questions = [
  {id:'a',options:['x','y'],answer:-1}, {id:'b',options:['x','y'],answer:1},
  {id:'c',options:[],answer:-1}, {id:'d',options:['x','y','z'],answer:[1,2]},
  {id:'e',options:['x','y'],answer:1}
];
assert.deepEqual({...ctx.summarizeProgress(questions,state)},
  {total:5,answered:4,correct:2,wrong:1,starred:1,unscored:1,accuracy:'67%',percent:80});
assert.equal(ctx.summarizeProgress([questions[0]],state).accuracy,'—');
assert.equal(ctx.summarizeProgress([],state).percent,0);
const chapters = ['reading','listening'].map(type => ({type,title:'Passage 1'}));
assert.equal(ctx.filterChapters(chapters,'listening',' PASSAGE ')[0].index,1);
assert.equal(ctx.filterChapters(chapters,'all','1').length,2);
assert.equal(ctx.filterChapters(chapters,'all','x').length,0);
console.log('进度与章节筛选 6 项通过');
