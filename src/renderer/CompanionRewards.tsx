import { useEffectEvent, useLayoutEffect, useState } from 'react';
import { Preview, type Crew } from './CompanionCrew.tsx';
import { furniture, pets, gear, rewardName, shinyPet, slotOf, type Furniture, type Pet, type Reward, type Gear } from './companionCrew.ts';
import { FurnitureArt } from './CompanionHabitat.tsx';
import { Icon } from './Icon.tsx';
import './companionRewards.css';

function isPet(item: Reward): item is Pet {
  return pets.some(pet => pet === item);
}

function isFurniture(item: Reward): item is Furniture {
  return furniture.some(piece => piece === item);
}

function isGear(item: Reward): item is Gear {
  return gear.some(piece => piece === item);
}

function RewardArt({ item, crew }: { item: Reward; crew: Crew }) {
  if (isFurniture(item)) {
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <FurnitureArt item={item} />
      </svg>
    );
  }
  if (isPet(item)) return <Preview pet={item} evolved shiny={crew.shiny.includes(item)} outfit={{}} />;
  if (isGear(item)) return <Preview pet={crew.favourite} shiny={crew.shiny.includes(crew.favourite)} outfit={{ [slotOf(item)]: item }} />;
  return <Preview pet={shinyPet(item)!} shiny outfit={{}} />;
}

function Gift() {
  return (
    <svg className="reward-gift" viewBox="0 0 64 64" aria-hidden="true" stroke="#341925" strokeWidth="2" strokeLinejoin="round">
      <g className="reward-box">
        <rect x="12" y="28" width="40" height="29" rx="5" fill="#db5368" />
        <path d="M13 31h38v6H13z" fill="#a23557" stroke="none" />
        <path d="M27 30h10v27H27z" fill="#ffca58" />
        <path d="m18 40 1 3 3 1-3 1-1 3-1-3-3-1 3-1zm26 5 1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="#fff4bd" stroke="none" />
        <g className="reward-lid">
          <path d="M32 22C5 21 13-5 27 12l5 8C43-5 61 18 32 22Z" fill="#ffd56a" />
          <path d="m21 14 11 7 11-7" fill="none" stroke="#ae5629" strokeLinecap="round" />
          <circle cx="32" cy="20" r="5" fill="#fff4bd" />
          <rect x="9" y="21" width="46" height="11" rx="3" fill="#ff8290" />
          <path d="M26 21h12v11H26z" fill="#ffe391" />
        </g>
      </g>
      <g className="reward-stars" fill="#ffdb65" stroke="none">
        <path d="M9 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm46 36 2 7 6 2-6 2-2 7-2-7-6-2 6-2ZM52 0l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z" />
        <circle cx="9" cy="51" r="2.5" fill="#ff8290" />
        <circle cx="61" cy="20" r="2" fill="#64e4b6" />
      </g>
    </svg>
  );
}

type RevealProps = { crew: Crew; available: boolean; open: () => void };

export function RewardReveal(props: RevealProps) {
  const first = props.crew.pending[0];
  return first ? <RewardBatch key={first} {...props} /> : null;
}

function RewardBatch({ crew, available, open }: RevealProps) {
  const [visible, setVisible] = useState(!document.hidden);
  const [batch, setBatch] = useState<Reward[]>();
  const showing = available && visible;
  // Freeze only when first shown. Later arrivals keep their own reveal, even across pauses.
  if (showing && !batch) setBatch(crew.pending);

  useLayoutEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  const finish = useEffectEvent(() => {
    if (showing && !document.hidden && batch) crew.acknowledge(batch);
  });
  useLayoutEffect(() => {
    if (!showing) return;
    const timer = window.setTimeout(finish, 5500);
    return () => clearTimeout(timer);
  }, [showing]);

  if (!showing || !batch) return null;
  const item = batch[0];
  return (
    <div className="reward-reveal" style={crew.style}>
      <button
        type="button"
        aria-label="View rewards"
        aria-describedby="reward-summary"
        onClick={() => {
          crew.acknowledge(batch);
          open();
        }}
      >
        <span className="reward-emblem">
          <Gift />
          <span className="reward-prize">
            <RewardArt item={item} crew={crew} />
          </span>
        </span>
        <span className="reward-copy" id="reward-summary" role="status">
          <span>Unlocked</span>
          <strong>{rewardName(item)}</strong>
          {batch.length > 1 ? `+${batch.length - 1} more` : 'View rewards'}
        </span>
      </button>
      <button type="button" className="icon-button" aria-label="Dismiss reward" onClick={() => crew.acknowledge(batch)}>
        <Icon name="close" />
      </button>
    </div>
  );
}

export function RewardHistory({ crew }: { crew: Crew }) {
  if (!crew.history.length) return <p>Earn outfits, furniture, evolutions and shinies. Your rewards will appear here.</p>;
  return (
    <ol className="reward-history" aria-label="Rewards, newest first">
      {crew.history.map(item => (
        <li key={item}>
          <span className="reward-emblem">
            <RewardArt item={item} crew={crew} />
          </span>
          <span>
            <strong>{rewardName(item)}</strong>
            {isPet(item) ? 'Evolution' : isFurniture(item) ? 'Furniture' : !isGear(item) ? `Shiny · ${crew.names[shinyPet(item)!]}` : slotOf(item) === 'costume' ? 'Costume' : 'Accessory'}
          </span>
        </li>
      ))}
    </ol>
  );
}
