// SPDX-License-Identifier: AGPL-3.0-or-later
import {browser} from 'wxt/browser';
export const defaults=['mail.google.com','outlook.live.com','outlook.office.com','outlook.office365.com','mail.yahoo.com','mail.proton.me','mail.zoho.com','icloud.com','accounts.google.com','login.microsoftonline.com','login.live.com','bitwarden.com','1password.com','lastpass.com','dashlane.com','keepersecurity.com','protonpass.com','pass.proton.me','chase.com','bankofamerica.com','wellsfargo.com','capitalone.com','citi.com','americanexpress.com','paypal.com','usbank.com','bankofindia.co.in','icicibank.com','hdfcbank.com','onlinesbi.sbi','nhs.uk','mychart.com','mychart.org','myhealth.va.gov','kaiserpermanente.org','kp.org','healthcare.gov','login.gov','id.me','ssa.gov','irs.gov','uidai.gov.in','digilocker.gov.in','gov.uk','my.gov.au'];
export function excludes(host:string,rules:string[]){
 return rules.some(rule=>host===rule||host.endsWith('.'+rule));
}
export async function allowedSiteFor(hostname: string, incognito: boolean){
 const settings=await browser.storage.local.get(['excludedSites','trustedSites','privateWindows']);
 if(incognito&&settings.privateWindows!==true)return false;
 const host=hostname.toLowerCase().replace(/\.$/,'');
 const added=Array.isArray(settings.excludedSites)?settings.excludedSites:[];
 const exceptions=Array.isArray(settings.trustedSites)?settings.trustedSites:[];
 return !excludes(host,added)&&(!excludes(host,defaults)||exceptions.includes(host));
}

export function allowedSite(){
 return allowedSiteFor(location.hostname, !!browser.extension?.inIncognitoContext);
}
