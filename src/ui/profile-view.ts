import type { ProfileRepository } from '../persistence/profile-repository';

export type ProfileElements = {
  bestWpm: HTMLElement;
  lifetimeWpm: HTMLElement;
  recentWpm: HTMLElement;
};

export function renderProfile(elements: ProfileElements, speeds: ReturnType<ProfileRepository['readJourneySpeeds']>, liveBest = 0): void {
  setSpeed(elements.bestWpm, Math.max(liveBest, speeds.best));
  setSpeed(elements.lifetimeWpm, speeds.count ? Math.round(speeds.total / speeds.count) : 0);
  setSpeed(elements.recentWpm, Math.max(0, ...speeds.recent));
}

function setSpeed(element: HTMLElement, value: number): void {
  const valueElement = element.querySelector('strong');
  if (valueElement) valueElement.textContent = `${value} WPM`;
}
