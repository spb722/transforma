# Food database

`transforma-foods.xlsx` holds 218 foods: Kerala, all-India and general ones. The app does not use it yet.

- `foods/*.json`: what we know about each food: names, recipe, servings, links. Change foods here.
- `foods.py`: calculates the nutrients from USDA data and writes the spreadsheet. Its first lines say how to use it.
- Never change nutrient values in the spreadsheet by hand: the next build replaces them.

Dishes are calculated from usual home recipes, so they are estimates. "unknown" does not mean 0. Web pages were only used
to compare calories. Nutrient data: U.S. Department of Agriculture, FoodData Central, public domain (CC0 1.0).
