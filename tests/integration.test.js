'use strict';
const { test } = require('node:test'); const assert = require('node:assert/strict'); const net = require('net'); const { Aedes } = require('aedes'); const mqtt = require('mqtt'); const { io } = require('socket.io-client'); const { once } = require('events'); const { createApp } = require('../backend/server');
const delay = ms => new Promise(r=>setTimeout(r,ms));
async function until(fn) { for(let i=0;i<100;i++){if(fn()) return; await delay(20);} throw new Error('timeout'); }
test('MQTT to browsers: registration, live state, commands, disconnect and retained recovery', async t => {
 const broker=new Aedes(); await broker.listen(); const tcp=net.createServer(broker.handle); tcp.listen(0,'127.0.0.1'); await once(tcp,'listening'); const url=`mqtt://127.0.0.1:${tcp.address().port}`;
 const app=createApp({mqttUrl:url, commandTimeout:400, staleMs:5000}); app.server.listen(0,'127.0.0.1'); await once(app.server,'listening'); const web=`http://127.0.0.1:${app.server.address().port}`;
 let restarted, late;
 const device=mqtt.connect(url,{clientId:'test-device',will:{topic:'circuitlab/v1/devices/a/status',payload:'{"status":"offline"}',retain:true,qos:1}}); const b=mqtt.connect(url,{clientId:'test-b'}); const browser=io(web); let snap; browser.on('snapshot',s=>snap=s);
 t.after(async()=>{browser.close(); if (late) late.close(); device.end(true); b.end(true); app.close(); if (restarted) restarted.close(); await new Promise(r=>broker.close(r)); await new Promise(r=>tcp.close(r));});
 await Promise.all([once(device,'connect'),once(b,'connect')]); await until(()=>app.client.connected && snap?.broker);
 const send=(c,id,k,v,retain=true)=>new Promise((r,j)=>c.publish(`circuitlab/v1/devices/${id}/${k}`,JSON.stringify(v),{qos:1,retain},e=>e?j(e):r()));
 const meta=(name,board)=>({name,group:'Grupo',board,components:[{id:'led',name:'LED',type:'led',controllable:true},{id:'sensor',name:'Sensor',type:'analog'}]});
 for(const [c,id,board] of [[device,'a','ESP32'],[b,'b','ESP32-S3']]) { await send(c,id,'meta',meta(id,board)); await send(c,id,'status',{status:'online'}); await send(c,id,'state',{values:{led:false,sensor:10}}); }
 await until(()=>snap?.devices.length===2 && snap.devices.every(d=>d.states.led===false)); await send(device,'a','state',{values:{led:true,sensor:11}}); await until(()=>snap.devices.find(d=>d.id==='a').states.led===true); assert.equal(snap.devices.find(d=>d.id==='b').states.led,false);
 late=io(web); let lateSnap; late.on('snapshot',s=>lateSnap=s); await until(()=>lateSnap?.devices.length===2); assert.equal(lateSnap.devices.find(d=>d.id==='a').states.led,true);
 await new Promise(r=>device.subscribe('circuitlab/v1/devices/a/command',r)); device.on('message',async(_topic,payload)=>{const c=JSON.parse(payload); await send(device,'a','state',{values:{led:c.value,sensor:11},requestId:c.requestId});});
 const result=await new Promise(r=>browser.emit('command',{device:'a',component:'led',value:false},r)); assert.equal(result.ok,true); await until(()=>snap.devices.find(d=>d.id==='a').states.led===false);
 const expired=await new Promise(r=>browser.emit('command',{device:'b',component:'led',value:true},r)); assert.equal(expired.ok,false);
 const denied=await new Promise(r=>browser.emit('command',{device:'a',component:'sensor',value:true},r)); assert.equal(denied.ok,false);
 await send(device,'a','status',{status:'offline'}); await until(()=>!snap.devices.find(d=>d.id==='a').online); await send(device,'a','status',{status:'online'}); await send(device,'a','meta',meta('a','ESP32')); await until(()=>snap.devices.find(d=>d.id==='a').online); assert.equal(snap.devices.length,2);
 device.publish('circuitlab/v1/devices/a/state','{bad'); await delay(50); assert.equal(snap.devices.length,2);
 restarted=createApp({mqttUrl:url}); await until(()=>restarted.store.list().length===2 && restarted.store.get('a').states.led===false); assert.equal(restarted.store.get('b').board,'ESP32-S3');
});
