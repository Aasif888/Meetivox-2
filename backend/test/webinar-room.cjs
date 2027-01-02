// Verify the installed LiveKit SDK contract without contacting a media server.
const assert = require('node:assert/strict');
const path = require('node:path');
require('ts-node').register({transpileOnly:true,project:path.join(__dirname,'../tsconfig.json')});
const { RoomServiceClient, DataPacket_Kind } = require('livekit-server-sdk');
const { WebinarRoomService } = require('../src/webinars/webinar-room.service');

async function main() {
  Object.assign(process.env,{LIVEKIT_URL:'wss://example.invalid',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'test-only-room-secret-at-least-32-characters'});
  const rooms = new WebinarRoomService();
  const claims = async (host, name) => JSON.parse(Buffer.from((await rooms.token('fixture-room',host?'host:fixture':'attendee:fixture',host,name)).token.split('.')[1],'base64url'));
  const host = await claims(true,'Aasif Mohd'), attendee = await claims(false,'Private attendee');
  assert.equal(host.name,'Aasif Mohd');
  assert.equal(host.video.canPublish,true);
  assert.equal(host.video.canPublishData,true);
  assert.equal(attendee.video.canSubscribe,true);
  assert.equal(attendee.video.canPublish,false);
  assert.equal(attendee.video.canPublishData,false);
  assert.equal(attendee.video.hidden,true);
  assert.deepEqual(attendee.video.canPublishSources,[]);
  assert.ok(!attendee.name, 'hidden attendee identity is not exposed in media metadata');
  assert.equal((await claims(true,'')).name,'Host');
  const original = RoomServiceClient.prototype.sendData;
  let sent = false;
  RoomServiceClient.prototype.sendData = async (room,data,kind,options) => {
    assert.equal(room,'fixture-room');
    assert.equal(new TextDecoder().decode(data),'refresh');
    assert.equal(kind,DataPacket_Kind.RELIABLE);
    assert.deepEqual(options,{topic:'meetivox-webinar-engagement-v1'});
    sent = true;
  };
  try { await rooms.engagementChanged('fixture-room'); assert.equal(sent,true); }
  finally { RoomServiceClient.prototype.sendData = original; }
  console.log('PASS host display name, private subscribe-only attendees and server notification to the whole room');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
