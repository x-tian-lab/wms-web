import { defineStore } from 'pinia';
export const useSession=defineStore('session',{
  state:()=>({token:sessionStorage.getItem('wms-token')||'',user:null}),
  actions:{
    login(value){this.token=value.token;this.user=value;sessionStorage.setItem('wms-token',value.token);},
    clear(){this.token='';this.user=null;sessionStorage.removeItem('wms-token');}
  }
});
