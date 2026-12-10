---
title: Why GAE Works
image: /assets/post-card/post-card-23-v20260818.jpg
cardImagePosition: center 25%
published: 2026-12-10
description: 从 n-step 优势估计出发，通过偏差与方差权衡、奖励塑形及响应函数，拆解 GAE 的数学原理及其有效性。
tags:
  - RL
  - GAE
category: RL
section: notes
author: nikonikoni
---

# Why GAE Works

## 1. 回顾优势估计

考虑策略梯度定理：

$$
\nabla_\theta J(\theta)
=\mathbb E_{\pi_\theta}\left[
\nabla_\theta\log\pi_\theta(a_t\mid s_t)Q^\pi(s_t,a_t)
\right].
$$

它有一个重要性质：引入一个仅依赖于状态的基准函数 $b(s_t)$，不会改变策略梯度。这是因为

$$
\begin{aligned}
&\mathbb E_{a_t\sim\pi_\theta(\cdot\mid s_t)}
\left[\nabla_\theta\log\pi_\theta(a_t\mid s_t)b(s_t)\right]\\
&=b(s_t)\sum_a\pi_\theta(a\mid s_t)\nabla_\theta\log\pi_\theta(a\mid s_t)\\
&=b(s_t)\nabla_\theta\sum_a\pi_\theta(a\mid s_t)=0.
\end{aligned}
$$

因此，

$$
\nabla_\theta J(\theta)
=\mathbb E_{\pi_\theta}\left[
\nabla_\theta\log\pi_\theta(a_t\mid s_t)
\left(Q^\pi(s_t,a_t)-b(s_t)\right)
\right].
$$

不仅如此，选择合适的基准函数，还可以使我们在使用随机样本近似真实梯度时减小估计的方差。可以得出，能最小化此方差的最优基准为

$$
b^*(s_t)=
\frac{
\mathbb E_{a_t\sim\pi_\theta(\cdot\mid s_t)}\left[
\left\|\nabla_\theta\log\pi_\theta(a_t\mid s_t)\right\|^2Q^\pi(s_t,a_t)
\right]
}{
\mathbb E_{a_t\sim\pi_\theta(\cdot\mid s_t)}\left[
\left\|\nabla_\theta\log\pi_\theta(a_t\mid s_t)\right\|^2
\right]
}.
$$

由于其形式较为复杂，我们通常采用更简单的次优基准：

$$
b(s_t)=\mathbb E_{a_t\sim\pi_\theta(\cdot\mid s_t)}
\left[Q^\pi(s_t,a_t)\right]=V^\pi(s_t).
$$

由此，策略梯度可以写为

$$
\nabla_\theta J(\theta)
=\mathbb E_{\pi_\theta}\left[
\nabla_\theta\log\pi_\theta(a_t\mid s_t)A^\pi(s_t,a_t)
\right],
$$

其中

$$
A^\pi(s_t,a_t)=Q^\pi(s_t,a_t)-V^\pi(s_t)
$$

为优势函数，反映了某一动作相对于当前策略平均行为的优势。

那么，如何估计优势函数呢？

## 2. 优势函数估计

### 2.1 n-step 估计

假设我们已经有一个近似价值函数 $V_\phi(s)$，$r_t$ 表示从 $s_t$ 执行 $a_t$ 并转移至 $s_{t+1}$ 时获得的奖励，$V^\pi,Q^\pi,A^\pi$ 均采用折扣因子 $\gamma$。

定义 $n$-step 回报及优势估计：

$$
G_t^{(n)}=\sum_{l=0}^{n-1}\gamma^l r_{t+l}
+\gamma^n V_\phi(s_{t+n}),
$$

$$
\boxed{
\hat A_t^{(n)}=G_t^{(n)}-V_\phi(s_t)
=\sum_{l=0}^{n-1}\gamma^l r_{t+l}
+\gamma^n V_\phi(s_{t+n})-V_\phi(s_t)
}.
$$

- 当 $n=1$ 时，退化为单步 TD 估计：

  $$
  \hat A_t^{\mathrm{TD}}=r_t+\gamma V_\phi(s_{t+1})-V_\phi(s_t).
  $$

- 当 $n=T-t$ 时，若 $s_T$ 为终止状态且 $V_\phi(s_T)=0$，则退化为 MC 估计：

  $$
  \hat A_t^{\mathrm{MC}}=\sum_{l=0}^{T-t-1}\gamma^l r_{t+l}-V_\phi(s_t).
  $$

我们来分析一下二者的偏差与方差。

### 2.2 Bias-Variance Tradeoff

定义价值函数的估计误差为

$$
\varepsilon(s)=V_\phi(s)-V^\pi(s).
$$

将其代入 $n$-step 优势估计，得到

$$
\begin{aligned}
\hat A_t^{(n)}
={}&\sum_{l=0}^{n-1}\gamma^l r_{t+l}
+\gamma^n V^\pi(s_{t+n})-V^\pi(s_t)\\
&+\gamma^n\varepsilon(s_{t+n})-\varepsilon(s_t).
\end{aligned}
$$

由贝尔曼方程，

$$
\mathbb E_\pi\left[
\sum_{l=0}^{n-1}\gamma^l r_{t+l}+\gamma^n V^\pi(s_{t+n})
\mid s_t,a_t\right]=Q^\pi(s_t,a_t).
$$

因此，

$$
\mathbb E_\pi[\hat A_t^{(n)}\mid s_t,a_t]
=A^\pi(s_t,a_t)+\gamma^n\mathbb E_\pi[\varepsilon(s_{t+n})\mid s_t,a_t]
-\varepsilon(s_t),
$$

即

$$
\boxed{
\operatorname{Bias}(\hat A_t^{(n)}\mid s_t,a_t)
=\gamma^n\mathbb E_\pi[\varepsilon(s_{t+n})\mid s_t,a_t]
-\varepsilon(s_t)
}.
$$

其中，$-\varepsilon(s_t)$ 仅依赖于状态，可以视为额外的基准项，不会给策略梯度引入偏差。真正影响策略梯度的是自举产生的误差 $\gamma^n\mathbb E_\pi[\varepsilon(s_{t+n})\mid s_t,a_t]$。当 $0\leq\gamma<1$ 且价值函数误差有界时，该项随 $n$ 增大而趋于零。

对于方差，由于在给定 $s_t,a_t$ 后，$V_\phi(s_t)$ 是常数，因此

$$
\operatorname{Var}(\hat A_t^{(n)}\mid s_t,a_t)
=\operatorname{Var}(G_t^{(n)}\mid s_t,a_t).
$$

随着 $n$ 增大，估计通常会引入更多随机奖励及状态转移，方差往往增大。

又因为

$$
\operatorname{MSE}(\hat A_t^{(n)})
=\operatorname{Bias}(\hat A_t^{(n)})^2
+\operatorname{Var}(\hat A_t^{(n)}),
$$

所以选择固定的 $n$ 时，通常需要在偏差与方差之间权衡。

## 3. 广义优势估计

定义 TD 残差：

$$
\delta_t^V=r_t+\gamma V_\phi(s_{t+1})-V_\phi(s_t).
$$

则有

$$
\begin{aligned}
\hat A_t^{(1)}&=\delta_t^V,\\
\hat A_t^{(2)}&=r_t+\gamma r_{t+1}+\gamma^2V_\phi(s_{t+2})-V_\phi(s_t)\\
&=\delta_t^V+\gamma\delta_{t+1}^V.
\end{aligned}
$$

推广可得

$$
\hat A_t^{(k)}=\sum_{l=0}^{k-1}\gamma^l\delta_{t+l}^V.
$$

在 $n$-step 估计中，我们需要选择固定的 $n$ 来权衡偏差与方差。那么，我们是否可以对所有步数的优势估计进行加权平均，从而构造一种更灵活的估计？

由此，对于 $0\leq\lambda<1$，定义 GAE：

$$
\begin{aligned}
\hat A_t^{\mathrm{GAE}(\gamma,\lambda)}
&=(1-\lambda)\sum_{k=1}^{\infty}\lambda^{k-1}\hat A_t^{(k)}\\
&=(1-\lambda)\left[\delta_t^V+\lambda(\delta_t^V+\gamma\delta_{t+1}^V)+\cdots\right]\\
&=(1-\lambda)\left[\delta_t^V(1+\lambda+\lambda^2+\cdots)
+\gamma\delta_{t+1}^V(\lambda+\lambda^2+\cdots)+\cdots\right]\\
&=\delta_t^V+\gamma\lambda\delta_{t+1}^V+(\gamma\lambda)^2\delta_{t+2}^V+\cdots.
\end{aligned}
$$

最终得到

$$
\boxed{\hat A_t^{\mathrm{GAE}(\gamma,\lambda)}
=\sum_{l=0}^{\infty}(\gamma\lambda)^l\delta_{t+l}^V}.
$$

## 4. 奖励塑形

### 4.1 基于势函数的奖励塑形

为了理解 GAE，我们引入奖励塑形。

设原始奖励为 $r(s,a,s')$，引入一个任意的状态标量函数 $\Phi:\mathcal S\to\mathbb R$，称为势函数。定义塑形后的奖励：

$$
\tilde r(s,a,s')=r(s,a,s')+\gamma\Phi(s')-\Phi(s).
$$

这一过程称为基于势函数的奖励塑形。考虑塑形后的折扣回报：

$$
\begin{aligned}
\tilde G_t
&=\sum_{l=0}^{\infty}\gamma^l\tilde r_{t+l}\\
&=\sum_{l=0}^{\infty}\gamma^l r_{t+l}
+\sum_{l=0}^{\infty}\gamma^{l+1}\Phi(s_{t+l+1})
-\sum_{l=0}^{\infty}\gamma^l\Phi(s_{t+l})\\
&=G_t-\Phi(s_t).
\end{aligned}
$$

这里假设 $0\leq\gamma<1$ 且势函数有界。

于是，

$$
\begin{aligned}
\tilde Q^{\pi,\gamma}(s,a)
&=\mathbb E_\pi[\tilde G_t\mid s_t=s,a_t=a]\\
&=Q^{\pi,\gamma}(s,a)-\Phi(s),\\
\tilde V^{\pi,\gamma}(s)
&=V^{\pi,\gamma}(s)-\Phi(s).
\end{aligned}
$$

进而，

$$
\boxed{
\tilde A^{\pi,\gamma}(s,a)
=\tilde Q^{\pi,\gamma}(s,a)-\tilde V^{\pi,\gamma}(s)
=A^{\pi,\gamma}(s,a)
}.
$$

即在相同折扣因子 $\gamma$ 下，基于势函数的奖励塑形不改变优势函数。

若令 $\Phi(s)=V^{\pi,\gamma}(s)$，则

$$
\begin{cases}
\tilde V^{\pi,\gamma}(s)=0,\\
\tilde Q^{\pi,\gamma}(s,a)=A^{\pi,\gamma}(s,a).
\end{cases}
$$

此时，塑形后的奖励恰好为真实价值函数的 TD 残差：

$$
\tilde r_t=r_t+\gamma V^{\pi,\gamma}(s_{t+1})-V^{\pi,\gamma}(s_t)
=\delta_t^{V^{\pi,\gamma}}.
$$

实际中，我们只能令 $\Phi(s)=V_\phi(s)$，于是 $\tilde r_t=\delta_t^V$。当 $\lambda=1$ 时，GAE 即塑形奖励的 $\gamma$-折扣回报；当 $\lambda<1$ 时，则有

$$
\hat A_t^{\mathrm{GAE}(\gamma,\lambda)}
=\sum_{l=0}^{\infty}(\gamma\lambda)^l\tilde r_{t+l}
=\sum_{l=0}^{\infty}(\gamma\lambda)^l\delta_{t+l}^V.
$$

因此，**GAE 可以视为对原始奖励进行塑形后，再采用更强折扣的 MC 估计。**

### 4.2 响应函数

要理解为什么奖励塑形后可以采用更强的折扣，我们先定义响应函数：

$$
\chi(l;s_t,a_t)=\mathbb E_\pi[r_{t+l}\mid s_t,a_t]
-\mathbb E_\pi[r_{t+l}\mid s_t].
$$

它衡量当前动作相对于策略平均行为对 $l$ 步之后奖励的影响。于是，

$$
\begin{aligned}
A^{\pi,\gamma}(s_t,a_t)
&=\sum_{l=0}^{\infty}\gamma^l\left(
\mathbb E_\pi[r_{t+l}\mid s_t,a_t]-\mathbb E_\pi[r_{t+l}\mid s_t]\right)\\
&=\sum_{l=0}^{\infty}\gamma^l\chi(l;s_t,a_t).
\end{aligned}
$$

由于 $\gamma^l$ 随 $l$ 指数衰减，若直接减小 $\gamma$，便可能忽略当前动作对较远未来奖励的影响，从而使折扣优势偏离无折扣优势。

令 $\Phi=V^{\pi,\gamma}$，塑形后的响应函数为

$$
\tilde\chi(l;s_t,a_t)=\mathbb E_\pi[\tilde r_{t+l}\mid s_t,a_t]
-\mathbb E_\pi[\tilde r_{t+l}\mid s_t].
$$

**当 $l=0$ 时：** 由贝尔曼方程，

$$
\begin{aligned}
\mathbb E_\pi[\tilde r_t\mid s_t,a_t]
&=Q^{\pi,\gamma}(s_t,a_t)-V^{\pi,\gamma}(s_t)\\
&=A^{\pi,\gamma}(s_t,a_t),\\
\mathbb E_\pi[\tilde r_t\mid s_t]
&=\sum_a\pi(a\mid s_t)A^{\pi,\gamma}(s_t,a)=0.
\end{aligned}
$$

因此，

$$
\tilde\chi(0;s_t,a_t)=A^{\pi,\gamma}(s_t,a_t).
$$

**当 $l>0$ 时：** 由状态价值函数的贝尔曼方程，

$$
\begin{aligned}
\mathbb E_\pi[\tilde r_{t+l}\mid s_{t+l}]
&=\mathbb E_\pi[r_{t+l}+\gamma V^{\pi,\gamma}(s_{t+l+1})\mid s_{t+l}]
-V^{\pi,\gamma}(s_{t+l})\\
&=0.
\end{aligned}
$$

由马尔可夫性质和全期望公式，

$$
\begin{aligned}
\mathbb E_\pi[\tilde r_{t+l}\mid s_t,a_t]
&=\mathbb E_\pi\left[\mathbb E_\pi[\tilde r_{t+l}\mid s_{t+l}]\mid s_t,a_t\right]=0,\\
\mathbb E_\pi[\tilde r_{t+l}\mid s_t]&=0.
\end{aligned}
$$

因此，对于 $l>0$，有 $\tilde\chi(l;s_t,a_t)=0$。综上，

$$
\boxed{
\tilde\chi(l;s_t,a_t)=
\begin{cases}
A^{\pi,\gamma}(s_t,a_t),&l=0,\\
0,&l>0.
\end{cases}
}
$$

即

$$
\tilde A^{\pi,\gamma}(s_t,a_t)
=\sum_{l=0}^{\infty}\gamma^l\tilde\chi(l;s_t,a_t)
=\tilde\chi(0;s_t,a_t)
=A^{\pi,\gamma}(s_t,a_t).
$$

**当势函数为真实价值函数时，奖励塑形将时间上延迟的响应转化为即时响应，而不改变原有的折扣优势。**

因此，在 GAE 的表达式

$$
\hat A_t^{\mathrm{GAE}(\gamma,\lambda)}
=\delta_t^V+\gamma\lambda\delta_{t+1}^V+(\gamma\lambda)^2\delta_{t+2}^V+\cdots
$$

中，若 $V_\phi=V^{\pi,\gamma}$，未来的 TD 残差对当前优势估计的条件期望没有贡献，却会引入额外的随机波动。此时，即使取 $\lambda=0$，也不会使优势估计产生偏差。

但实际上 $V_\phi$ 只是近似价值函数，奖励塑形只能在一定程度上缩短响应在时间上的分布，因此不能取 $\lambda=0$。

## References

- Schulman, J., Moritz, P., Levine, S., Jordan, M. I., & Abbeel, P. (2016). [High-Dimensional Continuous Control Using Generalized Advantage Estimation](https://arxiv.org/abs/1506.02438). *International Conference on Learning Representations (ICLR)*. 
