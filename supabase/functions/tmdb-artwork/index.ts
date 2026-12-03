// Separate staging-ready authenticated public artwork relay. No user-supplied host or redirect.
const LIMIT=2*1024*1024;
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
export function artworkPath(value:unknown){return typeof value==='string'&&/^\/t\/p\/(?:w92|w154|w185|w342|w500|w780|w1280)\/[A-Za-z0-9_-]{1,100}\.(?:jpg|jpeg|png|webp)$/i.test(value)?value:null;}
function reply(status:number,error:string){return new Response(JSON.stringify({error}),{status,headers:{...CORS,'Content-Type':'application/json','Cache-Control':'no-store'}});}
async function bounded(body:ReadableStream<Uint8Array>|null,limit:number){if(!body)throw Error('empty');const reader=body.getReader(),parts:Uint8Array[]=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit)throw Error('limit');parts.push(value);}const result=new Uint8Array(n);let i=0;for(const p of parts){result.set(p,i);i+=p.length;}return result;}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}
function valid(m:string,b:Uint8Array){return b.length>=12&&b.length<=LIMIT&&((m==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)||(m==='image/png'&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)||(m==='image/webp'&&b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80));}
export function createArtworkHandler({fetcher=fetch,supabaseUrl,now=()=>Date.now()}:{fetcher?:typeof fetch;supabaseUrl?:string;now?:()=>number}={}){
  let until=0,total=0,inflight=0;const accounts=new Map<string,number>();
  return async (request:Request)=>{
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:CORS});
    if(request.method!=='POST')return reply(405,'Method not allowed');
    const auth=request.headers.get('authorization'),key=request.headers.get('apikey');
    if(!auth?.startsWith('Bearer ')||!key||!supabaseUrl)return reply(401,'Unauthorized');
    if(inflight>=4)return reply(429,'Busy');inflight++;
    try{
      let path;try{if(Number(request.headers.get('content-length'))>512)throw Error();const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(request.body,512)));if(!v||Object.keys(v).length!==1)throw Error();path=artworkPath(v.path);}catch(_){return reply(400,'Invalid request');}
      if(!path)return reply(400,'Invalid artwork path');
      const userResponse=await fetcher(supabaseUrl+'/auth/v1/user',{headers:{authorization:auth,apikey:key,accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!userResponse.ok)return reply(401,'Unauthorized');
      const user=await userResponse.json();if(typeof user?.id!=='string'||!user.id)return reply(401,'Unauthorized');
      if(now()>=until){until=now()+60000;total=0;accounts.clear();}const count=accounts.get(user.id)||0;
      if(count>=60||total>=300)return reply(429,'Rate limit');accounts.set(user.id,count+1);total++;
      const response=await fetcher('https://image.tmdb.org'+path,{headers:{accept:'image/jpeg,image/png,image/webp'},redirect:'error',signal:AbortSignal.timeout(8000)});
      if(!response.ok){await response.body?.cancel().catch(()=>{});return reply(502,'Artwork upstream unavailable');}
      const mime=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
      if(!['image/jpeg','image/png','image/webp'].includes(mime)||Number(response.headers.get('content-length'))>LIMIT){await response.body?.cancel().catch(()=>{});return reply(502,'Invalid artwork');}
      const bytes=await bounded(response.body,LIMIT);if(!valid(mime,bytes))return reply(502,'Invalid artwork');
      return new Response(bytes,{headers:{...CORS,'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }catch(_){return reply(503,'Artwork unavailable');}finally{inflight--;}
  };
}
if(typeof Deno!=='undefined')Deno.serve(createArtworkHandler({supabaseUrl:Deno.env.get('SUPABASE_URL')}));
