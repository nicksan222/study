Regression lecture, second half. Everything today came back to one small quantity:

$$
e_i = y_i - \hat y_i
$$

Observed minus fitted. *In that order.* Positive residual = the point is above the line.

## Small example: two groups as a regression

I used `measurements.csv`, coding control as 0 and treatment as 1.

```python
import pandas as pd
import statsmodels.formula.api as smf

data = pd.read_csv("measurements.csv")
by_group = smf.ols("response ~ group", data).fit()
by_order = smf.ols("response ~ sample", data).fit()

print(by_group.params.round(2).to_dict())
print(by_group.resid.round(2).tolist())
print(round(by_group.rsquared, 3), round(by_order.rsquared, 3))
```

```text
{'Intercept': 71.0, 'group[T.treatment]': 6.0}
[-3.0, 1.0, -1.0, 3.0, -1.0, 2.0, -2.0, 1.0]
0.706 0.758
```

- Intercept 71 = control mean. Slope 6 = treatment mean − control mean ($77-71$)
- Residuals add up to zero, inside each group too
- Residual sum of squares: $9+1+1+9+1+4+4+1 = 30$
- Residual standard error: $\sqrt{30/(8-2)} = \sqrt{5} \approx 2.24$
- $R^2 = 1 - 30/102 = 0.706$

### Then the uncomfortable bit

Look at the second model. The sample *number* alone explains **more** (0.758) than the group. Samples 1–4 are all control and 5–8 are all treatment, so if they were measured in that order, a slow drift of the instrument would look the same as a treatment effect. The residuals cannot separate the two. Only **randomising the order** could.

I don't know if the sample number really is the measurement order. Ask!

## Why look at a plot at all

Drawn on the board: $x=1,\dots,6$ and $y=x^2$. The best line is $\hat y = 7x - 9.33$, with $R^2 = 0.958$. Sounds excellent. The residuals:

| $x$ | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| $e$ | 3.33 | −0.67 | −2.67 | −2.67 | −0.67 | 3.33 |

Positive, negative, positive: a clear **U**. The line is the wrong shape even though $R^2$ is high.

## What each pattern says

| Residuals against fitted values | Problem | First thing to try |
| --- | --- | --- |
| Shapeless cloud | none visible | carry on |
| Curve | non-linearity | add $x^2$, transform |
| Funnel | changing variance | log $y$, robust SE |
| One lonely point | outlier, maybe influential | check the record, refit without it |
| Waves against time | dependence | model the time structure |

## Normality, in the right place

The assumption is about the **errors**, not about $y$ or $x$. Use a Q–Q plot of the residuals. It matters most for small samples and for prediction intervals.

## Outlier, leverage, influence

- *outlier*: strange $y$ for its $x$
- *leverage*: strange $x$
- *influence*: the line moves when it is removed. Needs some of both

I always answered "outlier" for all three.

- [x] Compute the eight residuals by hand
- [ ] Plot them against sample number
- [ ] Read about Cook's distance (only the idea, not the formula)
