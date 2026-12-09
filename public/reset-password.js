const form=document.querySelector("#resetForm");
const msg=document.querySelector("#msg");
const button=document.querySelector("#submit");
form.addEventListener("submit",async(event)=>{
  event.preventDefault();msg.className="msg";msg.textContent="";
  const password=document.querySelector("#password").value;
  const confirm=document.querySelector("#confirm").value;
  const token=new URLSearchParams(location.search).get("token");
  if(!token){msg.textContent="This reset link is missing its token. Request a new password setup email.";return;}
  if(password.length<10){msg.textContent="Use at least 10 characters.";return;}
  if(password!==confirm){msg.textContent="The passwords do not match.";return;}
  button.disabled=true;button.textContent="Updating…";
  try{
    const response=await fetch("/api/auth/reset-password",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,newPassword:password})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.message||data.error||"Password reset failed. Request a new link.");
    msg.className="msg ok";msg.textContent="Password updated. You can now sign in.";
    form.reset();setTimeout(()=>location.replace("/auth.html"),1400);
  }catch(error){msg.textContent=error.message;}
  finally{button.disabled=false;button.textContent="Update password";}
});