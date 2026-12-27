import { createRoot } from 'react-dom/client';
import { Companion } from './CompanionView.tsx';
import { CompanionGuest } from './CompanionCrew.tsx';
import { pets } from './companionCrew.ts';
import './companion.css';

const guest = new URLSearchParams(location.search).get('guest');
const pet = pets.find(name => name === guest);
createRoot(document.getElementById('root')!).render(guest === null ? <Companion /> : pet && <CompanionGuest pet={pet} />);
