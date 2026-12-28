import { isIP } from 'node:net';
import { auth } from '@clerk/nextjs/server';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
export async function webinarProxy(request:Request,path:string[],publicRoute=false){
 const tail=path.slice(1).join('/'),method=request.method;
 const valid=publicRoute ? /^webinar-[a-z0-9]{8}$/.test(path[0]||'') && (method==='GET'&&['','status','recap','ai-summary'].includes(tail)||method==='POST'&&['register','join','engagement'].includes(tail)) :
  (path.length===0&&['GET','POST'].includes(method)) || (path.length===1&&path[0]==='setup'&&method==='GET') || /^[a-f0-9-]{36}$/i.test(path[0]||'') && (method==='GET'&&['','ai-recap','engagement','presence','registrations','registrations/export','attendance/export','recording'].includes(tail)||method==='PATCH'&&tail===''||method==='POST'&&['ai-recap','engagement','start','host-token','end','cancel','remove','recording/start','recording/stop','recording/notice','recap/publish','recap/unpublish'].includes(tail)||method==='DELETE'&&/^registrations\/[a-f0-9-]{36}$/i.test(tail));
 if(!valid)return Response.json({message:'Not found.'},{status:404,headers});
 if(method!=='GET'&&request.headers.get('origin')!==new URL(request.url).origin)return Response.json({message:'Invalid request origin.'},{status:403,headers});
 try{
  const upstream:Record<string,string>={'Content-Type':'application/json'};
  const ipHeader=process.env.WEBINAR_CLIENT_IP_HEADER;const clientIP=ipHeader?request.headers.get(ipHeader):null;
  if(clientIP&&isIP(clientIP))upstream['X-Forwarded-For']=clientIP;
  if(!publicRoute){const session=await auth();const token=session.userId?await session.getToken():null;if(!token)return Response.json({message:'Sign in to manage your webinars.'},{status:401,headers});upstream.Authorization=`Bearer ${token}`;}
  let body:string|undefined;if(['POST','PATCH'].includes(method)){const raw=await request.text();if(raw.length>16384)return Response.json({message:'Request is too large.'},{status:413,headers});try{body=JSON.stringify(raw?JSON.parse(raw):{});}catch{return Response.json({message:'Invalid request.'},{status:400,headers});}}
  const query=new URLSearchParams();for(const k of ['view','cursor']){const v=new URL(request.url).searchParams.get(k);if(v)query.set(k,v);}
  const base=(process.env.BACKEND_API_URL||'http://127.0.0.1:4000/api').replace(/\/$/,'');
  const result=await fetch(`${base}/${publicRoute?'public/':''}webinars${path.length?'/'+path.join('/'):''}?${query}`,{method,headers:upstream,body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)});
  if(!result.headers.get('content-type')?.includes('application/json'))throw Error();
  return Response.json(await result.json(),{status:result.status,headers});
 }catch{return Response.json({message:'The webinar service could not be reached. Please retry.'},{status:503,headers});}
}
