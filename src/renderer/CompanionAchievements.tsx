import { Preview, type Crew } from './CompanionCrew.tsx';
import { achievement, collectionOf, gear, furniture, pets, rewardName, shinyNames, shinyOdds, unlockHint, unlocked, type Gear, type Reward } from './companionCrew.ts';
import { festivalWindow } from './companionFestivals.ts';
import './companionAchievements.css';

const collections = (['Legendary', 'Halloween', 'Christmas', 'Lunar New Year', 'Classic'] as const).map(name => ({
  name,
  items: gear.filter(item => collectionOf(item) === name),
}));

function Unlocks({ crew, title, items }: { crew: Crew; title: string; items: readonly Reward[] }) {
  return (
    <details>
      <summary>
        <span>
          {items.filter(item => unlocked(crew, item)).length} / {items.length}
        </span>
        {title}
      </summary>
      {items.map(item => {
        const earned = unlocked(crew, item);
        return (
          <div key={item} className="achievement-item">
            <div className="achievement-line">
              <b>{rewardName(item)}</b>
              <span className={earned ? 'ok-text' : 'faint'}>{earned ? 'Earned' : 'Locked'}</span>
            </div>
            <p>{unlockHint(crew, item)}</p>
          </div>
        );
      })}
    </details>
  );
}

export function Achievements({ crew, tryOn }: { crew: Crew; tryOn: (item: Gear) => void }) {
  return (
    <div className="crew-achievements">
      <div className="achievement-line">
        <b>Gear earned</b>
        <strong>
          {crew.earned.length} / {gear.length}
        </strong>
      </div>
      <progress aria-label="Gear earned" value={crew.earned.length} max={gear.length} />
      <div className="achievement-line">
        <span>Souvenirs · {crew.souvenirs.length}</span>
        <span>Bug fixes · {crew.bugs.length}</span>
      </div>
      <p>Finish tasks in different projects to collect souvenirs.</p>
      <div className="achievement-line">
        <b>Group routine</b>
        <span className={crew.groupUnlocked ? 'ok-text' : 'faint'}>{crew.groupUnlocked ? 'Earned' : 'Locked'}</span>
      </div>
      <p>Run five workers in one session.</p>
      <details className="shiny-achievements">
        <summary>
          <span>
            {crew.discovered.length} / {pets.length}
          </span>
          Shinies
        </summary>
        {crew.discovered.length < pets.length && (
          <p>
            1 in {shinyOdds} per completion. Guaranteed within {shinyOdds - crew.drySpell} more.
          </p>
        )}
        {pets.map(pet => {
          const found = crew.discovered.includes(pet);
          return (
            <div className="achievement-item achievement-line" key={pet}>
              <Preview pet={pet} shiny outfit={{}} />
              <div className="ellipsis">
                <b>{shinyNames[pet]}</b>
                <p className="ellipsis">{crew.names[pet]}</p>
              </div>
              <span className={found ? 'ok-text' : 'faint'}>{found ? 'Found' : 'Locked'}</span>
            </div>
          );
        })}
      </details>
      <Unlocks crew={crew} title="Evolutions" items={pets} />
      <Unlocks crew={crew} title="Furniture" items={furniture} />
      {collections.map(({ name, items }, group) => (
        <details key={name} open>
          <summary>
            <span>
              {items.filter(item => crew.earned.includes(item)).length} / {items.length}
            </span>
            {name}
          </summary>
          {name !== 'Legendary' && name !== 'Classic' && <p>{festivalWindow(name)} · Open Arkride during the festival to unlock both items permanently.</p>}
          {items.map((item, index) => {
            const id = `goal-${group}-${index}`;
            const { current, goal, hint } = achievement(item, crew);
            const earned = crew.earned.includes(item);
            return (
              <div className="achievement-item" key={item}>
                <div className="achievement-line">
                  <b>{item}</b>
                  <button type="button" className="link" aria-label={`Try on ${item}`} aria-describedby={id} onClick={() => tryOn(item)}>
                    Try on
                  </button>
                </div>
                <div id={id}>
                  <p>{hint}</p>
                  <div className="achievement-line">
                    <span className={earned ? 'ok-text' : 'faint'}>{earned ? 'Earned' : 'Locked'}</span>
                    <progress aria-label={item} value={current} max={goal} />
                    {current} / {goal}
                  </div>
                </div>
              </div>
            );
          })}
        </details>
      ))}
    </div>
  );
}
