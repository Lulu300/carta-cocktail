import { Router, Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import {
  calculateCocktailAvailability,
  calculateAllCocktailsAvailability,
  simulateEvening,
} from '../services/availabilityService';
import { valid, validate } from '../validation/validate';
import { idRequest } from '../validation/common';
import { apiDocs } from '../openapi/routeDoc';
import {
  CocktailAvailabilities,
  CocktailAvailability,
  EveningSimulation,
  eveningRequest,
} from '../validation/availability';

const router = Router();
const doc = apiDocs('Availability');

router.post(
  '/evening',
  doc({
    operationId: 'simulateEvening',
    summary: 'Check the combined stock needed for an evening without changing it',
    description:
      'List each recipe once. Category totals include named bottles. Any unmeasured or unresolved line prevents confirmation.',
    responses: { 200: EveningSimulation },
    errors: { 404: 'A selected cocktail does not exist.' },
  }),
  validate(eveningRequest),
  async (_req: AuthRequest, res: Response) => {
    res.json(await simulateEvening(valid<typeof eveningRequest>(res).body));
  },
);

router.get(
  '/cocktails/:id',
  doc({
    operationId: 'getCocktailAvailability',
    summary: 'Get how many servings of a cocktail the stock allows',
    responses: { 200: CocktailAvailability },
    errors: { 404: 'No cocktail has this id.' },
  }),
  validate(idRequest),
  async (_req: AuthRequest, res: Response) => {
    const availability = await calculateCocktailAvailability(
      valid<typeof idRequest>(res).params.id,
    );
    res.json(availability);
  },
);

router.get(
  '/cocktails',
  doc({
    operationId: 'listCocktailAvailabilities',
    summary: 'Get how many servings of each cocktail the stock allows',
    description: 'By cocktail id.',
    responses: { 200: CocktailAvailabilities },
  }),
  async (_req: AuthRequest, res: Response) => {
    const availabilities = await calculateAllCocktailsAvailability();
    res.json(availabilities);
  },
);

export default router;
