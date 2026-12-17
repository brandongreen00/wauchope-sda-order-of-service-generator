import { comingSabbath } from '../prefill/sabbath.js';

const emptySong = () => ({ number: null, title: '', key: '', modulation: null });

// A well-shaped blank order of service: only the date is filled in (the coming
// Sabbath, Sydney time). No names, songs or classes.
export function emptyState(now = new Date()) {
  const sabbath = comingSabbath(now);
  return {
    date: { day: sabbath.day, month: sabbath.month },
    people: { av: '', pianist: '', songTeam: '' },
    classes: { frontOfChurch: '', backOfChurch: '', seekersHall: '', threeAngels: '' },
    praiseWorship: [{ id: 'pw1', ...emptySong() }],
    kidsSong: { id: 'kids', ...emptySong() },
    childrensStory: true,
    hymns: {
      invocational: emptySong(),
      postOffering: emptySong(),
      beforeSermon: emptySong(),
      closing: emptySong(),
    },
  };
}
