import test from 'node:test';
import assert from 'node:assert/strict';
import { getGenerationJob, getArtifactJson, artifactDownload } from '../src/session-api.ts';

const job = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const artifact = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
test('scoped generation API uses exact authenticated paths', async () => {
  const requests = [];
  const fetcher = async (url,options) => {
    requests.push([url,options]);
    return Response.json({id:job, status:'Completed',artifactRefs:[]});
  };
  await getGenerationJob('token',job,undefined,fetcher);
  await getArtifactJson('token',job,artifact,undefined,fetcher);
  assert.equal(requests[0][0],'/api/generation-jobs/'+job);
  assert.equal(requests[1][0],'/api/generation-jobs/'+job+'/artifacts/'+artifact+'/content');
  assert.equal(new Headers(requests[1][1].headers).get('authorization'),'Bearer token');
});
test('invalid identifiers cannot become URLs', async () => {
  let called=false;
  await assert.rejects(()=>getGenerationJob('token','../projects',undefined,async()=>{called=true;return Response.json({})}));
  assert.equal(called,false);
});
test('downloads use authenticated fetch and return blobs', async () => {
  const result=await artifactDownload('token',job,artifact,undefined,async(url,opts)=>{
    assert.equal(url,'/api/generation-jobs/'+job+'/artifacts/'+artifact+'/content');
    assert.equal(new Headers(opts.headers).get('authorization'),'Bearer token');
    return new Response('zip data');
  });
  assert.equal(await result.text(),'zip data');
});
