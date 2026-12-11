// SPDX-License-Identifier: AGPL-3.0-or-later
import {useState,useEffect} from 'preact/hooks';
import {themes,type Theme,observeTheme,saveTheme} from './theme';
export function ThemePicker(){
 const [theme,setTheme]=useState<Theme>('dark');
 useEffect(()=>observeTheme(setTheme),[]);
 return <select aria-label="Theme" value={theme} onChange={e=>void saveTheme(e.currentTarget.value as Theme)}>
   {themes.map(value=><option value={value} key={value}>{value[0]!.toUpperCase()+value.slice(1)}</option>)}
 </select>;
}
