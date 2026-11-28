import Link from 'next/link';
import { ArrowLeft, Sparkles } from 'lucide-react';

export default function NotFound() {
  return <div className="room-error panel"><div className="page-eyebrow" style={{ justifyContent: 'center' }}><span><Sparkles size={13} /></span> OFF THE MAP</div><h1 className="page-title" style={{ marginTop: 9 }}>Wrong <span>arena.</span></h1><p className="page-lead" style={{ margin: '10px auto 17px' }}>That page doesn’t exist, but there are plenty of good questions waiting.</p><Link href="/" className="button button-dark"><ArrowLeft size={14} /> Back to discovery</Link></div>;
}
