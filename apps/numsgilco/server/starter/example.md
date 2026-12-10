A member of an imaginary expedition, for the [[Kitchen sink]]'s queries to find. Its properties are in the rail;
a vars block (in the editor) computes the rest with the kitchen sink's functions.

```vars
// How much this member can carry, and how full their pack is, in percent.
Carry = [[Kitchen sink]].carry(Strength)
Load = round(Pack / Carry * 100)
Modifier = [[Kitchen sink]].modifier(Strength)
```

Carries up to `= Carry` kg, with a pack `= Load`% full; strength modifier `= Modifier`.
