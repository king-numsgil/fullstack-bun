A member of an imaginary expedition, for the [[Kitchen sink]]'s queries to find. Its properties are in the rail;
the values below are computed with the kitchen sink's functions.

```vars
// How much this member can carry, and how full their pack is, in percent.
Carry = [[Kitchen sink]].carry(Strength)
Load = round(Pack / Carry * 100)
Modifier = [[Kitchen sink]].modifier(Strength)
```
