import { createRoot } from 'react-dom/client';
import { Companion } from './CompanionView.tsx';
import { CompanionGuest } from './CompanionCrew.tsx';
import { pets } from './companionCrew.ts';
import { CompanionPreviews } from './CompanionPreviews.tsx';
import './companion.css';

const query = new URLSearchParams(location.search);
const guest = query.get('guest');
const pet = pets.find(name => name === guest);
createRoot(document.getElementById('root')!).render(query.get('previews') === '1' ? <CompanionPreviews /> : guest === null ? <Companion /> : pet && <CompanionGuest pet={pet} />);
