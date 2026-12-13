/**
 * ARVÉ Google Sheets backend for login-by-email and order requests.
 * Paste into Extensions > Apps Script attached to the intended Google Sheet.
 * Run setup() once, then deploy Web app: Execute as me, access Anyone.
 * Passwords are not saved as plaintext; demo password authentication only.
 * Before public launch, use a managed auth service and independent security review.
 * COD orders are recorded in Sheets; no online payments are processed.
 */
const ACCOUNT_HEADERS = ['Account ID','Email','Name','Created At','Last Login','Password Salt','Password Hash','Birthdate','Phone','Address','Email Verified At','Address Details JSON'];
const ORDER_HEADERS = ['Order ID','Created At','Account ID','Email','Customer Name','Phone','Delivery Address','Items JSON','Item Count','Status','Notes','Prices JSON','Subtotal PHP','Payment Method','Address Details JSON'];
const VALID_COLLECTIONS = ['Orbit','Essential','Long Sleeve'];
const VALID_COLORS = ['Burgundy','Stone','Charcoal','Plum','Navy','Forest'];
const VALID_SIZES = ['S','M','L','XL','XXL'];
const PRICE_PHP = {Orbit:399,Essential:399,'Long Sleeve':599};
function sheet_(name, headers) {
  const ss=SpreadsheetApp.getActiveSpreadsheet();
  if(!ss) throw new Error('Open this script from your Google Sheet.');
  const sh=ss.getSheetByName(name)||ss.insertSheet(name);
  if(sh.getLastRow()===0) {sh.appendRow(headers);sh.setFrozenRows(1);}
  else {
    // Add the new address column without rewriting any existing rows or headers.
    const column=headers.indexOf('Address Details JSON')+1;
    if(sh.getMaxColumns()<column)sh.insertColumnsAfter(sh.getMaxColumns(),column-sh.getMaxColumns());
    const header=sh.getRange(1,column);
    const current=String(header.getValue()||'').trim();
    if(current&&current!=='Address Details JSON')throw Error('The address details column in '+name+' is already used. Please check the sheet headers.');
    if(!current){
      const hasData=sh.getLastRow()>1&&sh.getRange(2,column,sh.getLastRow()-1,1).getValues().some(row=>row[0]!==''&&row[0]!==null);
      if(hasData)throw Error('The address details column in '+name+' contains existing data. Please check the sheet headers.');
      header.setValue('Address Details JSON');
    }
  }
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
    if(Array.isArray(raw))cart=raw.slice(0,25).filter(x=>x&&VALID_COLLECTIONS.includes(x.collection)&&VALID_COLORS.includes(x.color)&&VALID_SIZES.includes(x.size)&&Number.isInteger(Number(x.quantity))&&Number(x.quantity)>=1&&Number(x.quantity)<=25).map(x=>({collection:x.collection,color:x.color,size:x.size,quantity:Number(x.quantity)}));
  }catch(err){}
  const mode=(e&&e.parameter&&e.parameter.mode)==='checkout'?'checkout':'account';
  const html=HtmlService.createHtmlOutputFromFile('Index').getContent()
    .replace('cartItems=[];', 'cartItems='+JSON.stringify(cart)+';')
    .replace("let pageMode='account';", "let pageMode="+JSON.stringify(mode)+";");
  return HtmlService.createHtmlOutput(html)
    .setTitle('ARVÉ · Account & Checkout')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
function normalizedEmail_(e){
  const email=String(e||'').trim().toLowerCase();
  if(!/^[^=+\-@\s][^\s@]*@[^\s@]+\.[^\s@]+$/.test(email)||email.length>180)throw Error('Enter a valid email address.');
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
function addressText_(value,label,max,required){
  if(value===undefined||value===null)value='';
  if(typeof value!=='string')throw Error('Enter a valid '+label+'.');
  const text=value.replace(/\s+/g,' ').trim();
  if((required&&!text)||text.length>max||/[\u0000-\u001f\u007f]/.test(text))throw Error('Enter a valid '+label+'.');
  return text;
}
function addressLocation_(value,label){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Select your '+label+'.');
  const code=addressText_(value.code,label+' code',10,true);
  if(!/^\d{9,10}$/.test(code))throw Error('Select your '+label+' again.');
  return {code,name:addressText_(value.name,label,120,true)};
}
function cleanAddressDetails_(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||value.countryCode!=='PH')throw Error('Select a delivery address in the Philippines.');
  const details={
    version:1,countryCode:'PH',country:'Philippines',
    region:addressLocation_(value.region,'region'),
    province:value.province===null||value.province===undefined?null:addressLocation_(value.province,'province'),
    city:addressLocation_(value.city,'city or municipality'),
    barangay:addressLocation_(value.barangay,'barangay'),
    street:addressText_(value.street,'house number and street',160,true),
    subdivision:addressText_(value.subdivision,'subdivision or building',100,false),
    postalCode:addressText_(value.postalCode,'postal code',4,false)
  };
  if(details.postalCode&&!/^\d{4}$/.test(details.postalCode))throw Error('Enter a four-digit postal code, or leave it blank.');
  return details;
}
function deliveryAddress_(form){
  // Older saved accounts and the previous form still send one address string.
  if(form.addressDetails===undefined||form.addressDetails===null)return {address:safe_(form.address,500),addressDetails:null};
  const details=cleanAddressDetails_(form.addressDetails);
  const parts=[details.street,details.subdivision,details.barangay.name,details.city.name];
  if(details.province)parts.push(details.province.name);
  parts.push(details.region.name,details.postalCode,'Philippines');
  const full=parts.filter(Boolean).join(', ');
  if(full.length>500)throw Error('Your delivery address is too long. Please shorten the street or subdivision details.');
  const address=safe_(full,500);
  if(address.length>500)throw Error('Your delivery address is too long. Please shorten the street or subdivision details.');
  return {address,addressDetails:details};
}
function savedAddressDetails_(value){
  if(!value)return null;
  try{return cleanAddressDetails_(JSON.parse(String(value)))}catch(err){return null}
}
/**
 * Prototype password auth. Hashes are salted and peppered but this custom
 * Apps Script implementation is NOT a substitute for audited managed auth.
 * Signup email verification is included; no password-reset flow is provided.
 */
function passwordHash_(password,salt) {
  const props=PropertiesService.getScriptProperties();
  let pepper=props.getProperty('ARVE_PASSWORD_PEPPER');
  if(!pepper){
    const lock=LockService.getScriptLock();lock.waitLock(10000);
    try{
      pepper=props.getProperty('ARVE_PASSWORD_PEPPER');
      if(!pepper){pepper=Utilities.getUuid()+Utilities.getUuid();props.setProperty('ARVE_PASSWORD_PEPPER',pepper);}
    }finally{lock.releaseLock();}
  }
  let hash=key_(salt+':'+password+':'+pepper);
  for(let i=0;i<6000;i++)hash=key_(hash+':'+salt+':'+pepper);
  return hash;
}
function sessionFor_(row){
  const user={id:String(row[0]),email:String(row[1]),name:String(row[2]),phone:String(row[8]||''),address:String(row[9]||''),addressDetails:savedAddressDetails_(row[11])};
  const token=Utilities.getUuid()+Utilities.getUuid();
  CacheService.getScriptCache().put('session_'+key_(token),JSON.stringify(user),21600);
  return {ok:true,token,name:user.name,email:user.email,phone:user.phone,address:user.address,addressDetails:user.addressDetails};
}

/**
 * Two-step account creation. Pending records are held only in temporary
 * server-side cache until an emailed code has been successfully verified.
 * This is a prototype: add managed authentication and abuse controls
 * before accepting public customer registrations.
 */
function validateSignupPassword_(password){
  if(!(password.length>=6&&password.length<=128&&
    /[A-Z]/.test(password)&&/[0-9]/.test(password)&&
    /[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E]/.test(password)))throw Error("Use 6–128 characters, with at least one uppercase letter, one number, and one special character such as *.");
}
// Private helper (underscore suffix): not callable through google.script.run.
function logSignupMailError_(err,redactions){
  const reference='MAIL-'+Utilities.getUuid().slice(0,8).toUpperCase();
  let detail=String(err&&err.message?err.message:'Unknown MailApp error');
  (redactions||[]).filter(Boolean).map(String).sort((a,b)=>b.length-a.length)
    .forEach(value=>{detail=detail.split(value).join('[redacted]');});
  detail=detail.replace(/[^\s<>"'@]+@[^\s<>"'@]+/g,'[email redacted]')
    .replace(/\b\d{6}\b/g,'[code redacted]').slice(0,500);
  console.error(JSON.stringify({event:'signup_mail_failed',reference,error:detail}));
  return reference;
}
function sendSignupCode(form){
  if(!form||typeof form!=='object')throw Error('Please complete the sign-up form.');
  const email=normalizedEmail_(form.email);
  const name=safe_(form.name,80);
  const phone=safe_(form.phone,32);
  const delivery=deliveryAddress_(form);
  const address=delivery.address;
  const birthdate=String(form.birthdate||'');
  const password=String(form.password||'');
  if(name.length<2||phone.length<7||address.length<12){
    throw Error('Enter your name, phone number and full address.');
  }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(birthdate)||
     isNaN(Date.parse(birthdate))||new Date(birthdate)>new Date()){
    throw Error('Enter a valid birthdate.');
  }
  validateSignupPassword_(password);
  const rows=sheet_('Accounts',ACCOUNT_HEADERS).getDataRange().getValues();
  if(rows.slice(1).some(row=>String(row[1]).toLowerCase()===email)){
    throw Error('An account already uses this email. Please log in.');
  }
  const cache=CacheService.getScriptCache();
  const emailKey=key_(email);
  const cooldown='signup_cooldown_'+emailKey;
  const sendState=cache.get(cooldown);
  if(sendState)throw Error(sendState==='failed'
    ?'The last email could not be sent. Please wait up to 30 seconds before trying again.'
    :'Please wait 90 seconds before requesting another code.');
  const salt=Utilities.getUuid()+Utilities.getUuid();
  const passwordHash=passwordHash_(password,salt);
  const challenge=Utilities.getUuid()+Utilities.getUuid();
  const code=String(Math.floor(100000+Math.random()*900000));
  const pending={
    email,name,phone,address,addressDetails:delivery.addressDetails,birthdate,salt,passwordHash,
    codeHash:key_(challenge+':'+code),attempts:0
  };
  // Keep pending sign-up private to the backend. Expires after 10 minutes.
  cache.put('signup_pending_'+key_(challenge),JSON.stringify(pending),600);
  cache.put(cooldown,'1',90);
  try{
    MailApp.sendEmail({
      to:email,
      subject:'ARVÉ — Verify your email address',
      body:'Your ARVÉ verification code is '+code+'.\n\nIt expires in 10 minutes. Do not share this code. If you did not sign up for ARVÉ, ignore this email.'
    });
  }catch(err){
    cache.remove('signup_pending_'+key_(challenge));
    // Replace the successful-send wait with a short, bounded failure retry.
    cache.put(cooldown,'failed',30);
    const reference=logSignupMailError_(err,[email,code,password]);
    throw Error('Could not send the verification email. Please try again after 30 seconds. Reference: '+reference+'.');
  }
  return {ok:true,challenge,email,message:'A six-digit verification code was sent to your email. It expires in 10 minutes.'};
}
function verifySignupCode(challenge,code){
  challenge=String(challenge||'');
  code=String(code||'').trim();
  if(!/^[a-f0-9-]{72}$/i.test(challenge)||!/^[0-9]{6}$/.test(code)){
    throw Error('Enter the six-digit code sent to your email.');
  }
  const cache=CacheService.getScriptCache();
  const key='signup_pending_'+key_(challenge);
  const lock=LockService.getScriptLock();
  lock.waitLock(15000);
  try{
    const raw=cache.get(key);
    if(!raw)throw Error('Your verification code has expired. Return to Sign up to request a new code.');
    const pending=JSON.parse(raw);
    if(pending.attempts>=5){
      cache.remove(key);
      throw Error('Too many incorrect attempts. Request a new verification code.');
    }
    if(key_(challenge+':'+code)!==pending.codeHash){
      pending.attempts++;
      if(pending.attempts>=5)cache.remove(key);
      else cache.put(key,JSON.stringify(pending),600);
      throw Error('Incorrect verification code. Please try again.');
    }
    const sheet=sheet_('Accounts',ACCOUNT_HEADERS);
    const rows=sheet.getDataRange().getValues();
    if(rows.slice(1).some(row=>String(row[1]).toLowerCase()===pending.email)){
      cache.remove(key);
      throw Error('An account already uses this email. Please log in.');
    }
    const id='AC-'+Utilities.getUuid().slice(0,12).toUpperCase();
    const row=[id,pending.email,pending.name,new Date(),new Date(),
       pending.salt,pending.passwordHash,pending.birthdate,pending.phone,pending.address,new Date(),
       pending.addressDetails?JSON.stringify(pending.addressDetails):''];
    sheet.appendRow(row);
    cache.remove(key);
    return sessionFor_(row);
  }finally{lock.releaseLock();}
}
function loginAccount(email,password){
  email=normalizedEmail_(email);
  password=String(password||'');
  const cache=CacheService.getScriptCache();
  const failKey='login_fail_'+key_(email);
  if(Number(cache.get(failKey)||0)>=5)throw Error('Too many attempts. Try again in 15 minutes.');
  const sheet=sheet_('Accounts',ACCOUNT_HEADERS);
  const rows=sheet.getDataRange().getValues();
  let account=null,index=-1;
  for(let i=1;i<rows.length;i++)if(String(rows[i][1]).toLowerCase()===email){account=rows[i];index=i+1;break;}
  let valid=false;
  if(account&&String(account[5]||'')&&String(account[6]||'')){
    const received=passwordHash_(password,String(account[5]));
    const expected=String(account[6]);
    // Compare entire digests without an early exit.
    let diff=received.length^expected.length;
    for(let i=0;i<Math.max(received.length,expected.length);i++)diff|=(received.charCodeAt(i)||0)^(expected.charCodeAt(i)||0);
    valid=diff===0;
  }
  if(!valid){
    cache.put(failKey,String(Number(cache.get(failKey)||0)+1),900);
    throw Error('Incorrect email or password.');
  }
  cache.remove(failKey);
  sheet.getRange(index,5).setValue(new Date());
  return sessionFor_(account);
}
function logoutAccount(token){
  if(typeof token==='string')CacheService.getScriptCache().remove('session_'+key_(token));
  return {ok:true};
}
function user_(token){
  if(typeof token!=='string'||token.length<40)throw Error('Please sign in again.');
  const value=CacheService.getScriptCache().get('session_'+key_(token));
  if(!value)throw Error('Your session expired. Please sign in again.');
  return JSON.parse(value);
}
function getAccount(token){
  const user=user_(token);
  return {email:user.email,name:user.name,phone:user.phone,address:user.address,addressDetails:user.addressDetails||null};
}
function placeOrder(token,details,items){
  const user=user_(token);
  if(!details||typeof details!=='object')throw Error('Please fill in delivery details.');
  if(details.paymentMethod!=='COD')throw Error('Only Cash on Delivery is available.');
  const customer=safe_(details.name,80);
  const phone=safe_(details.phone,32);
  const delivery=deliveryAddress_(details);
  const address=delivery.address;
  const notes=safe_(details.notes,400);
  if(customer.length<2||phone.length<7||address.length<12)throw Error('Enter your full name, phone and full delivery address.');
  if(!Array.isArray(items)||items.length<1||items.length>25)throw Error('Your bag must contain 1–25 distinct selections.');
  const cleaned=items.map(x=>{
    if(!x||!VALID_COLLECTIONS.includes(x.collection)||!VALID_COLORS.includes(x.color)||!VALID_SIZES.includes(x.size))throw Error('Invalid product in your bag.');
    const qty=Number(x.quantity);
    if(!Number.isInteger(qty)||qty<1||qty>25)throw Error('Invalid item quantity.');
    return {collection:x.collection,color:x.color,size:x.size,quantity:qty,pricePHP:PRICE_PHP[x.collection]};
  });
  const count=cleaned.reduce((sum,x)=>sum+x.quantity,0);
  if(count>25)throw Error('Your bag cannot contain more than 25 pieces.');
  const subtotal=cleaned.reduce((sum,x)=>sum+x.quantity*x.pricePHP,0);
  const lock=LockService.getScriptLock();
  lock.waitLock(10000);
  try{
    const id='ARVE-'+Utilities.getUuid().slice(0,10).toUpperCase();
    sheet_('Orders',ORDER_HEADERS).appendRow([
      id,new Date(),user.id,user.email,customer,phone,address,
      JSON.stringify(cleaned),count,'Order placed - pending fulfillment',notes,
      JSON.stringify(cleaned.map(x=>({pricePHP:x.pricePHP,quantity:x.quantity}))),
      subtotal,'Cash on Delivery (COD)',delivery.addressDetails?JSON.stringify(delivery.addressDetails):''
    ]);
    return {ok:true,orderId:id,subtotalPHP:subtotal,
      message:'Your COD order has been recorded successfully. ARVÉ will contact you about availability and delivery. Shipping charges, if any, will be confirmed before dispatch.'};
  }finally{lock.releaseLock();}
}

