import type {ReactNode} from 'react';
import {PUBLIC_HOME,START_TRIP} from '@/lib/auth-return';
import './marketing.css';
export function PublicHeader(){return <><a className="hp-skip-link" href="#main-content">Skip to content</a><div className="hp-topbar"><div className="hp-wrap"><nav className="hp-nav" aria-label="Site"><a href={PUBLIC_HOME}><img src="/homepage/logo.webp" alt="Wanderlust home" width={960} height={148}/></a><div className="hp-nav-actions"><a className="hp-lnk" href="/sign-in">Sign in</a><a className="hp-btn hp-small" href={START_TRIP}>Start a trip</a></div></nav></div></div></>;}
export function PublicFooter(){return <footer className="hp-wrap" id="site-footer"><div className="hp-foot"><nav className="hp-foot-links" aria-label="Footer"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/contact">Contact us</a><a href="/photo-credits">Photo credits</a></nav><div className="hp-foot-base"><span>© 2026 Wanderlust</span></div></div></footer>;}
export function PublicShell({children}:{children:ReactNode}){return <div className="marketing support"><PublicHeader/><main className="hp-wrap" id="main-content">{children}</main><PublicFooter/></div>;}
