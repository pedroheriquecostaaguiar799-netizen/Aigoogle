import { AdBlockStats } from '../types';

export const KNOWN_AD_DOMAINS = [
  'doubleclick.net',
  'googleadservices.com',
  'googlesyndication.com',
  'adnxs.com',
  'ads.pubmatic.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'adroll.com',
  'moatads.com',
  'amazon-adsystem.com',
  'popads.net',
  'popcash.net',
  'propellerads.com',
  'adsterra.com',
  'facebook.com/tr',
  'analytics.google.com',
  'hotjar.com',
  'segment.io',
  'scorecardresearch.com',
  'quantserve.com',
  'smartadserver.com'
];

export const INITIAL_AD_STATS: AdBlockStats = {
  totalBlocked: 142,
  adsBlocked: 94,
  trackersBlocked: 38,
  popupsBlocked: 10,
  bandwidthSavedMb: 8.4,
  estimatedTimeSavedSec: 18.2,
  enabled: true,
  antiTrackerEnabled: true,
  popupsBlockedEnabled: true,
  whitelist: ['wikipedia.org', 'archive.org']
};

export class AdBlockerEngine {
  private stats: AdBlockStats;

  constructor(initialStats?: AdBlockStats) {
    this.stats = initialStats || INITIAL_AD_STATS;
  }

  public getStats(): AdBlockStats {
    return { ...this.stats };
  }

  public isUrlBlocked(url: string): { blocked: boolean; reason?: 'ad' | 'tracker' | 'popup' } {
    if (!this.stats.enabled) return { blocked: false };

    try {
      const urlObj = new URL(url.startsWith('http') ? url : `https://${url}`);
      const hostname = urlObj.hostname.toLowerCase();

      // Check whitelist
      if (this.stats.whitelist.some(domain => hostname.includes(domain))) {
        return { blocked: false };
      }

      // Check known ad domains
      for (const adDomain of KNOWN_AD_DOMAINS) {
        if (hostname.includes(adDomain)) {
          if (adDomain.includes('analytics') || adDomain.includes('hotjar') || adDomain.includes('segment') || adDomain.includes('scorecard')) {
            return { blocked: true, reason: 'tracker' };
          }
          if (adDomain.includes('popads') || adDomain.includes('popcash')) {
            return { blocked: true, reason: 'popup' };
          }
          return { blocked: true, reason: 'ad' };
        }
      }

      // Generic heuristics
      if (url.includes('/ads/') || url.includes('banner') || url.includes('tracker.js') || url.includes('pixel.gif')) {
        return { blocked: true, reason: 'ad' };
      }

      return { blocked: false };
    } catch {
      return { blocked: false };
    }
  }

  public recordBlocked(reason: 'ad' | 'tracker' | 'popup') {
    this.stats.totalBlocked += 1;
    if (reason === 'ad') this.stats.adsBlocked += 1;
    if (reason === 'tracker') this.stats.trackersBlocked += 1;
    if (reason === 'popup') this.stats.popupsBlocked += 1;

    this.stats.bandwidthSavedMb = +(this.stats.bandwidthSavedMb + 0.08).toFixed(2);
    this.stats.estimatedTimeSavedSec = +(this.stats.estimatedTimeSavedSec + 0.15).toFixed(1);
    return { ...this.stats };
  }

  public toggle(enabled: boolean) {
    this.stats.enabled = enabled;
    return { ...this.stats };
  }

  public toggleAntiTracker(enabled: boolean) {
    this.stats.antiTrackerEnabled = enabled;
    return { ...this.stats };
  }

  public addToWhitelist(domain: string) {
    if (!this.stats.whitelist.includes(domain)) {
      this.stats.whitelist.push(domain);
    }
    return { ...this.stats };
  }

  public removeFromWhitelist(domain: string) {
    this.stats.whitelist = this.stats.whitelist.filter(d => d !== domain);
    return { ...this.stats };
  }
}
