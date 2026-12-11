/**
 * ARVÉ Google Sheets backend for login-by-email and order requests.
 * Paste into Extensions > Apps Script attached to the intended Google Sheet.
 * Run setup() once, then deploy Web app: Execute as me, access Anyone.
 * No passwords are stored. Email one-time codes expire after 10 minutes.
 * Order requests do NOT charge customers; pricing/payment is not configured.
 */
const ACCOUNT_HEADERS = ['Account ID','Email','Name','Created At','Last Login'];
const ORDER_HEADERS = ['Order ID','Created At','Account ID','Email','Customer Name','Phone','Delivery Address','Items JSON','Item Count','Status','Notes','Prices JSON','Subtotal PHP'];
const VALID_COLLECTIONS = ['Orbit','Essential','Long Sleeve'];
const VALID_COLORS = ['Burgundy','Stone','Charcoal','Plum','Navy','Forest'];
const VALID_SIZES = ['S','M','L','XL','XXL'];
const PRICE_PHP = {Orbit:399,Essential:399,'Long Sleeve':599};
function sheet_(name, headers) {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  if(!ss) throw new Error('Open this script from your Google Sheet.');
  const sh=ss.getSheetByName(name)||ss.insertSheet(name);
  if(sh.getLastRow()===0) {sh.appendRow(headers);sh.setFrozenRows(1);}
  return sh;
}
function setup(){
  sheet_('Accounts',ACCOUNT_HEADERS);
  sheet_('Orders',ORDER_HEADERS);
}
function doGet(e){
  setup();
  // The cart is provided as a URL parameter so it works inside Apps Script's
  // own sandboxed iframe (cross-origin postMessage is not needed for loading).
  let cart=[];
  try {
    const raw=JSON.parse(String((e&&e.parameter&&e.parameter.cart)||'[]'));
    if(Array.isArray(raw))cart=raw.slice(0,25).filter(x=>x&&VALID_COLLECTIONS.includes(x.collection)&&VALID_COLORS.includes(x.color)&&VALID_SIZES.includes(x.size)).map(x=>({collection:x.collection,color:x.color,size:x.size}));
  }catch(err){}
  const html=HtmlService.createHtmlOutputFromFile('Index').getContent()
    .replace('cartItems=[];', 'cartItems='+JSON.stringify(cart)+';');
  return HtmlService.createHtmlOutput(html)
    .setTitle('ARVÉ · Account & Checkout')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function normalizedEmail_(e){
  const email=String(e||'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>180)throw Error('Enter a valid email address.');
  return email;
}
function key_(text){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(text))
   .map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
}
function safe_(value,max){
  let s=String(value||'').trim().slice(0,max);
  if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return s;
}
function sendLoginCode(email){
  email=normalizedEmail_(email);
  const cache=CacheService.getScriptCache();
  const key='otp_'+key_(email);
  const cooldown='cool_'+key_(email);
  if(cache.get(cooldown))throw Error('Please wait before requesting another code.');
  const code=String(Math.floor(100000+Math.random()*900000));
  cache.put(key,key_(code),600);
  cache.put(cooldown,'1',90);
  MailApp.sendEmail(email,'Your ARVÉ sign-in code','Your ARVÉ sign-in code is '+code+'. It expires in 10 minutes. If you did not request it, ignore this email.');
  return {ok:true,message:'A six-digit sign-in code was sent to your email.'};
}
function verifyLoginCode(email,code,name){
  email=normalizedEmail_(email);
  code=String(code||'').trim();
  if(!/^\d{6}$/.test(code))throw Error('Enter the six-digit code.');
  const cache=CacheService.getScriptCache();
  const codeKey='otp_'+key_(email);
  const triesKey='tries_'+key_(email);
  const tries=Number(cache.get(triesKey)||0);
  if(tries>=5)throw Error('Too many attempts. Request a new code later.');
  cache.put(triesKey,String(tries+1),600);
  if(!cache.get(codeKey)||cache.get(codeKey)!==key_(code))throw Error('Incorrect or expired code.');
  cache.remove(codeKey);cache.remove(triesKey);
  const sh=sheet_('Accounts',ACCOUNT_HEADERS);
  const values=sh.getDataRange().getValues();
  let account=null;
  for(let i=1;i<values.length;i++)if(String(values[i][1]).toLowerCase()===email){account={id:String(values[i][0]),name:String(values[i][2]||'')};sh.getRange(i+1,5).setValue(new Date());break;}
  if(!account){
    const id='AC-'+Utilities.getUuid().slice(0,12).toUpperCase();
    account={id,name:safe_(name,80)||email.split('@')[0]};
    sh.appendRow([id,email,account.name,new Date(),new Date()]);
  }
  const token=Utilities.getUuid()+Utilities.getUuid();
  cache.put('session_'+key_(token),JSON.stringify({id:account.id,email,name:account.name}),21600);
  return {ok:true,token,name:account.name,email};
}
function user_(token){
  if(typeof token!=='string'||token.length<40)throw Error('Please sign in again.');
  const value=CacheService.getScriptCache().get('session_'+key_(token));
  if(!value)throw Error('Your session expired. Please sign in again.');
  return JSON.parse(value);
}
function getAccount(token){
  const user=user_(token);
  return {email:user.email,name:user.name};
}
function placeOrder(token,details,items){
  const user=user_(token);
  if(!details||typeof details!=='object')throw Error('Please fill in delivery details.');
  const customer=safe_(details.name,80);
  const phone=safe_(details.phone,32);
  const address=safe_(details.address,500);
  const notes=safe_(details.notes,400);
  if(customer.length<2||phone.length<7||address.length<12)throw Error('Enter your full name, phone and full delivery address.');
  if(!Array.isArray(items)||items.length<1||items.length>25)throw Error('Your bag must contain 1–25 pieces.');
  const cleaned=items.map(x=>{
    if(!x||!VALID_COLLECTIONS.includes(x.collection)||!VALID_COLORS.includes(x.color)||!VALID_SIZES.includes(x.size))throw Error('Invalid product in your bag.');
    return {collection:x.collection,color:x.color,size:x.size,quantity:1,pricePHP:PRICE_PHP[x.collection]};
  });
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const id='ARVE-'+Utilities.getUuid().slice(0,10).toUpperCase();
    sheet_('Orders',ORDER_HEADERS).appendRow([
      id,new Date(),user.id,user.email,customer,phone,address,JSON.stringify(cleaned),cleaned.length,'Pending confirmation',notes,JSON.stringify(cleaned.map(x=>x.pricePHP)),cleaned.reduce((sum,x)=>sum+x.pricePHP,0)
    ]);
    return {ok:true,orderId:id,subtotalPHP:cleaned.reduce((sum,x)=>sum+x.pricePHP,0),message:'Order request received. ARVÉ will confirm availability and shipping before payment.'};
  }finally{lock.releaseLock();}
}
