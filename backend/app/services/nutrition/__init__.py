"""Nutrition per serving, worked out from a recipe's own ingredients.

`foods` holds USDA's figures, bundled. `defaults` says which food an
ingredient means when nobody has chosen one. `services.weights` turns an
amount into grams of that food, for costing as well as here. `facts` puts
them together for a recipe, and refuses to give a figure it cannot stand
behind.
"""
