import { colors, type Crew } from './CompanionCrew.tsx';
import { bond, friendPairs, friendshipGames, friendshipGoals, type Pet } from './companionCrew.ts';
import './companionFriends.css';

interface FriendsProps {
  crew: Crew;
  play: (a: Pet, b: Pet, game: (typeof friendshipGames)[number]) => void;
}

export function Friends({ crew, play }: FriendsProps) {
  return (
    <>
      <p>Play Picnic, Ball or Dance together to unlock games for each pair.</p>
      <ul className="friend-pairs" aria-label="Village friendships">
        {friendPairs.map(({ a, b, key }) => {
          const { points, level } = bond(crew, a, b);
          const pair = `${crew.names[a]} and ${crew.names[b]}`;
          return (
            <li key={key}>
              <div className="friend-label" title={pair}>
                <bdi style={{ color: colors[a] }}>{crew.names[a]}</bdi>
                <span>&amp;</span>
                <bdi style={{ color: colors[b] }}>{crew.names[b]}</bdi>
                <span className="friend-level" aria-label={`Level ${level}, ${points} of ${friendshipGoals[2]} plays`}>
                  Lv {level} · {points}/{friendshipGoals[2]}
                </span>
              </div>
              <div className="friend-games">
                {friendshipGames.map((game, index) => {
                  const locked = index >= level;
                  const goal = friendshipGoals[index];
                  const action = locked ? `${game} for ${pair} unlocks at ${goal} plays` : `Play ${game} with ${pair}`;
                  return (
                    <button key={game} type="button" disabled={locked} title={action} aria-label={action} onClick={() => play(a, b, game)}>
                      {game}
                      <span>{locked ? `${goal} plays` : 'Play'}</span>
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
