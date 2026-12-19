import{n as e}from"./rolldown-runtime-CrjiCqGf.js";/*@__NO_SIDE_EFFECTS__*/
function t(e){let t=[];for(let n in e)if(Array.isArray(e[n]))for(let r of e[n])t.push(n,r);else t.push(n,e[n]);return t}/*@__NO_SIDE_EFFECTS__*/
function n(...e){return function(...t){for(let n of e)n(...t)}}/*@__NO_SIDE_EFFECTS__*/
function r(e){return/* @__PURE__ */ Error(`[unenv] ${e} is not implemented yet!`)}/*@__NO_SIDE_EFFECTS__*/
function i(e){return Object.assign(()=>{throw/* @__PURE__ */ r(e)},{__unenv__:!0})}/*@__NO_SIDE_EFFECTS__*/
function a(e){let t=/* @__PURE__ */ i(e);return t.__promisify__=()=>/* @__PURE__ */ i(e+`.__promisify__`),t.native=t,t}/*@__NO_SIDE_EFFECTS__*/
function o(e){return class{__unenv__=!0;constructor(){throw Error(`[unenv] ${e} is not implemented yet!`)}}}var s=e((()=>{}));export{a,i,s as n,o,n as r,t as s,r as t};