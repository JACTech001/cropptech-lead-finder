const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options={}){const r=await fetch(url,{...options,credentials:"same-origin",headers:{"Content-Type":"application/json",...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||d.message||"Request failed.");return d;}
let current=null;
function select(value,items){return '<select data-field="'+items[0]+'">'+items[1].map(([v,l])=>'<option value="'+v+'" '+(v===value?'selected':'')+'>'+l+'</option>').join("")+'</select>';}
async function loadUsers(){
  const data=await api("/api/admin/users");$("#users").innerHTML=data.users.length?data.users.map(u=>'<tr data-user="'+esc(u.id)+'"><td><strong>'+esc(u.name||"Unnamed")+'</strong><span class="useremail">'+esc(u.email)+'</span></td><td>'+select(u.role||"viewer",["role",[["owner","Owner"],["administrator","Administrator"],["lead_researcher","Lead Researcher"],["career_manager","Career Manager"],["viewer","Viewer"]]])+'</td><td>'+select(u.lead_access||"none",["lead_access",[["none","No access"],["read","Read only"],["manage","Manage"]]])+'</td><td>'+select(u.career_access||"none",["career_access",[["none","No access"],["read","Read only"],["manage","Manage"]]])+'</td><td><span class="status '+(u.active?"":"off")+'">'+(u.active?"Active":"Deactivated")+'</span><br><label class="checks"><input type="checkbox" data-field="active" '+(u.active?"checked":"")+'> Active</label></td><td><button class="btn" data-save="'+esc(u.id)+'">Save</button></td></tr>').join(""):'<tr><td colspan="6">No accounts found.</td></tr>';
}
async function init(){
  const session=await api("/api/auth/session");
  if(!session.user||!["owner","administrator"].includes(session.access?.role)){location.replace("/");return;}
  current=session;
  if(session.access.role!=="owner")$("#role option[value=administrator]").disabled=true;
  await loadUsers();
}
$("#createUser").addEventListener("submit",async e=>{
  e.preventDefault();const b=$("#createButton"),m=$("#createMessage");b.disabled=true;m.textContent="";
  try{await api("/api/admin/users",{method:"POST",body:JSON.stringify({name:$("#name").value.trim(),email:$("#email").value.trim(),role:$("#role").value,lead_access:$("#leadAccess").value,career_access:$("#careerAccess").value})});$("#createUser").reset();m.textContent="Account created. Password setup email requested.";await loadUsers();}
  catch(err){m.textContent=err.message;}finally{b.disabled=false;}
});
$("#users").addEventListener("click",async e=>{
  const button=e.target.closest("[data-save]");if(!button)return;
  const row=button.closest("tr");button.disabled=true;
  try{await api("/api/admin/users/"+encodeURIComponent(button.dataset.save)+"/access",{method:"PATCH",body:JSON.stringify({role:row.querySelector('[data-field="role"]').value,lead_access:row.querySelector('[data-field="lead_access"]').value,career_access:row.querySelector('[data-field="career_access"]').value,active:row.querySelector('[data-field="active"]').checked})});$("#listMessage").textContent="Access updated.";await loadUsers();}
  catch(err){$("#listMessage").textContent=err.message;}finally{button.disabled=false;}
});
init().catch(error=>{$("#listMessage").textContent=error.message;$("#users").innerHTML='<tr><td colspan="6">Unable to load accounts.</td></tr>';});
