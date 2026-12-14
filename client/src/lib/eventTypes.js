// Life event types: key, group and icon. Labels come from i18n (events.types.<key>).
// Keys must match EVENT_TYPES in server/src/routes/events.js.
import {
  Award, Baby, BadgeCheck, Ban, BookOpen, Briefcase, Building2, Church, Cross, FileText, Flag, Flame,
  GraduationCap, Heart, HeartCrack, HeartHandshake, Home, Hospital, IdCard, Landmark, Languages, Medal,
  MessageSquare, Music, PartyPopper, Plane, PlaneLanding, Scroll, Shield, ShieldOff, Sparkles, Star,
  Stethoscope, Trophy, Truck, Tv, User, Users, UtensilsCrossed, Vote, Wine, Gem, MapPin, Siren, Smile,
  Dumbbell, Calendar, Tag,
} from 'lucide-react';
import { translate } from '../i18n/index.jsx';

const GROUPS = ['milestones', 'family', 'faith', 'work', 'places', 'personal', 'records'];

const TYPES = [
  ['birth', 'milestones', Baby], ['death', 'milestones', Cross], ['burial', 'milestones', Landmark],
  ['cremation', 'milestones', Flame], ['graduation', 'milestones', GraduationCap], ['retirement', 'milestones', Calendar],
  ['achievement', 'milestones', Trophy], ['award', 'milestones', Award], ['name_day', 'milestones', PartyPopper],
  ['name_change', 'milestones', Tag], ['illness', 'milestones', Stethoscope], ['hospitalization', 'milestones', Hospital],
  ['incidents', 'milestones', Siren],

  ['marriage', 'family', Gem], ['engagement', 'family', Heart], ['divorce', 'family', HeartCrack],
  ['relationship', 'family', HeartHandshake], ['twin', 'family', Users], ['reunion', 'family', Users],

  ['baptism', 'faith', Sparkles], ['communion', 'faith', Wine], ['religion', 'faith', BookOpen], ['church', 'faith', Church],

  ['education', 'work', BookOpen], ['academic_degree', 'work', GraduationCap], ['occupation', 'work', Briefcase],
  ['employer', 'work', Building2], ['military', 'work', Shield], ['demobilization', 'work', ShieldOff],
  ['membership', 'work', BadgeCheck], ['politics', 'work', Flag], ['elections', 'work', Vote],

  ['residence', 'places', Home], ['relocation', 'places', Truck], ['immigration', 'places', PlaneLanding],
  ['emigration', 'places', Plane], ['naturalization', 'places', Flag], ['settlement', 'places', MapPin],
  ['nationality', 'places', Flag], ['property', 'places', Home],

  ['personality', 'personal', Smile], ['description', 'personal', User], ['hobby', 'personal', Star],
  ['sports', 'personal', Dumbbell], ['idols', 'personal', Star], ['spoken_language', 'personal', Languages],
  ['favorite_music', 'personal', Music], ['favorite_food', 'personal', UtensilsCrossed], ['favorite_movies', 'personal', Tv],
  ['favorite_books', 'personal', BookOpen], ['favorite_restaurants', 'personal', UtensilsCrossed],

  ['will', 'records', Scroll], ['id_number', 'records', IdCard], ['crime', 'records', Ban],
  ['comment', 'records', MessageSquare], ['miscellaneous', 'records', FileText],
].map(([key, group, icon]) => ({ key, group, icon }));

const BY_KEY = Object.fromEntries(TYPES.map((t) => [t.key, t]));

/** { key, group, icon, label } for an event type key, label in the current language. */
export function eventType(key) {
  const type = BY_KEY[key] || { key, group: 'records', icon: Medal };
  const label = BY_KEY[key] ? translate(`events.types.${key}`) : translate('events.types.other');
  return { ...type, label };
}

/** Event types grouped for the <select> (as optgroups), in the current language. */
export const eventTypeGroups = () => GROUPS.map((group) => ({
  label: groupLabel(group),
  options: TYPES.filter((t) => t.group === group).map((t) => ({ value: t.key, label: translate(`events.types.${t.key}`) })),
}));

export const groupLabel = (group) => translate(`events.groups.${group}`);
