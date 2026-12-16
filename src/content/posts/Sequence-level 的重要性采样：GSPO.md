---
title: Sequence-level 的重要性采样：GSPO
image: /assets/post-card/post-card-50-v20261213.png
cardImagePosition: center 40%
published: 2026-12-16
description: 从 GRPO 中 Token-level 重要性采样的局限出发，推导 GSPO 的序列级优化目标与梯度，并进一步分析 GSPO-token 的 Stop Gradient 机制。
tags:
  - GSPO
  - Post-training
category: LLM
section: notes
author: nikonikoni
draft: false
---

# Sequence-level 的重要性采样：GSPO

## 一、GSPO 的动机

随着模型规模、稀疏性（如 MoE）及推理回答长度的增加，为提高硬件利用率，RL 训练所使用的 Rollout Batch Size 也随之增大。将 Rollout Batch 划分为多个 Mini-batch 进行梯度更新，意味着采样策略 $\pi_{\theta_{\mathrm{old}}}$ 与当前策略 $\pi_\theta$ 逐渐偏离，我们就需要重要性采样来修正策略分布。

忽略 KL 约束，采用 Outcome Supervision 的 GRPO 目标函数为：

$$
\begin{aligned}
\mathcal J_{\mathrm{GRPO}}(\theta)
=&\ \mathbb E_{x\sim\mathcal D,\ \{y_i\}_{i=1}^G\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid x)}
\left[
\frac{1}{G}\sum_{i=1}^G\frac{1}{|y_i|}
\sum_{t=1}^{|y_i|}
\min\left(
w_{i,t}(\theta)\hat A_i,\right.\right.\\
&\left.\left.\qquad
\operatorname{clip}(w_{i,t}(\theta),1-\epsilon,1+\epsilon)\hat A_i
\right)
\right].
\end{aligned}
$$

其中，$x$ 为 Prompt，$G$ 为 Group Size，$y_i$ 为第 $i$ 个回答，$y_{i,t}$ 为其第 $t$ 个 Token，$y_{i,<t}$ 为此前的 Token 序列。

重要性比率为：

$$
w_{i,t}(\theta)=
\frac{\pi_\theta(y_{i,t}\mid x,y_{i,<t})}
{\pi_{\theta_{\mathrm{old}}}(y_{i,t}\mid x,y_{i,<t})}.
$$

组相对优势估计为：

$$
\hat A_i=\frac{R_i-\bar R}{\operatorname{std}(R_1,\ldots,R_G)},
\qquad
R_i=R(x,y_i),\quad
\bar R=\frac{1}{G}\sum_{j=1}^{G}R_j.
$$

其中 $R_i$ 为完整回答的奖励，默认组内奖励标准差非零。

可以看出，GRPO 的重要性比率为 **Token-level**，而优势估计为 **Sequence-level**。GSPO 认为这种粒度的不一致是长序列 RL 训练不稳定的一个重要原因。

**（1）对特定条件分布的采样不足**

重要性采样的基本等式为：

$$
\mathbb E_{z\sim\pi_{\mathrm{tar}}}[f(z)]
=
\mathbb E_{z\sim\pi_{\mathrm{beh}}}
\left[
\frac{\pi_{\mathrm{tar}}(z)}{\pi_{\mathrm{beh}}(z)}f(z)
\right].
$$

当目标分布的支持集被行为分布覆盖时，可以利用行为分布的样本估计目标分布下的期望。这通常需要足够的样本来降低 Monte Carlo 估计的方差。

GRPO 中每个 Token 的实际采样来自：

$$
y_{i,t}\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid x,y_{i,<t}).
$$

而 GRPO 对 $\pi_{\theta_{\mathrm{old}}}(\cdot\mid x)$ 采样 $G$ 个完整回答，并不意味着对回答中的每一个 Next-token Distribution 都进行了 $G$ 次采样。当回答前缀发生分化，同一前缀下可能只有一次采样，难以通过多样本降低重要性采用的估计方差。

**（2）Token-level 比率无法完整修正 Sequence-level 分布差异**

考虑给定 $x$ 时的期望回答奖励：

$$
\begin{aligned}
J(\theta)
&=\mathbb E_{y\sim\pi_\theta(\cdot\mid x)}[R(x,y)]\\
&=\mathbb E_{y\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid x)}
\left[
\frac{\pi_\theta(y\mid x)}
{\pi_{\theta_{\mathrm{old}}}(y\mid x)}
R(x,y)
\right].
\end{aligned}
$$

根据自回归模型的概率分解：

$$
\pi_\theta(y\mid x)=
\prod_{t=1}^{|y|}\pi_\theta(y_t\mid x,y_{<t}).
$$

因此，完整的 Sequence-level 重要性比率为：

$$
\frac{\pi_\theta(y\mid x)}
{\pi_{\theta_{\mathrm{old}}}(y\mid x)}
=
\prod_{t=1}^{|y|}
\frac{\pi_\theta(y_t\mid x,y_{<t})}
{\pi_{\theta_{\mathrm{old}}}(y_t\mid x,y_{<t})}
=
\prod_{t=1}^{|y|}w_t(\theta).
$$

而 GRPO 的代理目标函数中只使用了当前位置的 $w_t(\theta)$。

**（3）Clipping 进一步造成优化不一致**

考虑一个正确回答，假设其优势为 $\hat A_i=1$。由于各 Token 的 $w_{i,t}(\theta)$ 不同，部分 Token 的比率可能超过 $1+\epsilon$，其对应策略目标项的梯度被截断，而其余 Token 仍参与梯度更新。

即：

- 评价：以完整回答为单位；
- 优化：以单个 Token 为单位。

这导致评价与优化的不统一。而随着回答长度增加，不同 Token 的权重差异及局部截断可能加剧训练不稳定。

## 二、GSPO

### 2.1 Sequence-level 重要性比率

直接采用完整回答的重要性比率：

$$
\frac{\pi_\theta(y_i\mid x)}
{\pi_{\theta_{\mathrm{old}}}(y_i\mid x)}
=
\prod_{t=1}^{|y_i|}w_{i,t}(\theta).
$$

但 Token-level 比率的连乘容易产生剧烈的数值波动，且不同长度回答的比率难以使用统一的 Clipping 范围。因此，GSPO引入长度归一化：

$$
\boxed{
s_i(\theta)=
\left(
\frac{\pi_\theta(y_i\mid x)}
{\pi_{\theta_{\mathrm{old}}}(y_i\mid x)}
\right)^{\frac{1}{|y_i|}}
}
$$

等价地，

$$
s_i(\theta)=
\exp\left(
\frac{1}{|y_i|}\sum_{t=1}^{|y_i|}
\log w_{i,t}(\theta)
\right).
$$

### 2.2 GSPO 的目标函数

仍然忽略 KL 约束：

$$
\boxed{
\begin{aligned}
\mathcal J_{\mathrm{GSPO}}(\theta)
=&\ \mathbb E_{x\sim\mathcal D,\ \{y_i\}_{i=1}^G\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid x)}
\left[
\frac{1}{G}\sum_{i=1}^G
\min\left(
s_i(\theta)\hat A_i,\right.\right.\\
&\left.\left.\qquad
\operatorname{clip}(s_i(\theta),1-\epsilon,1+\epsilon)\hat A_i
\right)
\right].
\end{aligned}
}
$$

其中组相对优势 $\hat A_i$ 的计算方式与 GRPO 相同。

GSPO 将重要性比率和 Clipping 都提升至 Sequence-level。

### 2.3 梯度分析

暂时忽略 Clipping 和 KL 约束。对 GSPO 的目标函数求梯度：

$$
\begin{aligned}
\nabla_\theta\mathcal J_{\mathrm{GSPO}}(\theta)
&=\mathbb E\left[
\frac{1}{G}\sum_{i=1}^G
\hat A_i\nabla_\theta s_i(\theta)
\right]\\
&=\mathbb E\left[
\frac{1}{G}\sum_{i=1}^G
\hat A_i s_i(\theta)\nabla_\theta\log s_i(\theta)
\right].
\end{aligned}
$$

由 $s_i(\theta)$ 的定义：

$$
\log s_i(\theta)=\frac{1}{|y_i|}
\left[
\log\pi_\theta(y_i\mid x)
-\log\pi_{\theta_{\mathrm{old}}}(y_i\mid x)
\right].
$$

旧策略的参数被冻结，故：

$$
\begin{aligned}
\nabla_\theta\log s_i(\theta)
&=\frac{1}{|y_i|}\nabla_\theta\log\pi_\theta(y_i\mid x)\\
&=\frac{1}{|y_i|}
\sum_{t=1}^{|y_i|}
\nabla_\theta\log\pi_\theta(y_{i,t}\mid x,y_{i,<t}).
\end{aligned}
$$

则：

$$
\boxed{
\nabla_\theta\mathcal J_{\mathrm{GSPO}}(\theta)
=
\mathbb E\left[
\frac{1}{G}\sum_{i=1}^{G}
\hat A_i s_i(\theta)
\frac{1}{|y_i|}
\sum_{t=1}^{|y_i|}
\nabla_\theta\log\pi_\theta(y_{i,t}\mid x,y_{i,<t})
\right].
}
$$

作为对比，由于

$$
\nabla_\theta w_{i,t}(\theta)
=w_{i,t}(\theta)
\nabla_\theta\log\pi_\theta(y_{i,t}\mid x,y_{i,<t}),
$$

GRPO 的梯度为：

$$
\boxed{
\nabla_\theta\mathcal J_{\mathrm{GRPO}}(\theta)
=
\mathbb E\left[
\frac{1}{G}\sum_{i=1}^{G}
\hat A_i\frac{1}{|y_i|}
\sum_{t=1}^{|y_i|}
w_{i,t}(\theta)
\nabla_\theta\log\pi_\theta(y_{i,t}\mid x,y_{i,<t})
\right].
}
$$

令 $g_{i,t}=\nabla_\theta\log\pi_\theta(y_{i,t}\mid x,y_{i,<t})$，则单个回答的梯度贡献可简记为：

$$
\begin{aligned}
\mathrm{GRPO}:&\quad
\frac{\hat A_i}{|y_i|}\sum_t w_{i,t}(\theta)g_{i,t},\\
\mathrm{GSPO}:&\quad
\frac{\hat A_i s_i(\theta)}{|y_i|}\sum_t g_{i,t}.
\end{aligned}
$$

所以，两者的区别在于重要性比率位于对 Token 求和的内部还是外部。GRPO 对不同 Token 单独加权，而 GSPO 对同一回答的 Token 梯度统一加权。

重新考虑 Clipping 时，GRPO 中尚未被截断的 Token 权重在 $\hat A_i>0$ 时属于 $(0,1+\epsilon]$，在 $\hat A_i<0$ 时属于 $[1-\epsilon,+\infty)$。被截断的目标项梯度为零。这使得 Token 间的权重差异可能进一步增大。

## 三、GSPO-token

### 3.1 Token-level 优势估计

在 Multi-turn RL 等场景下，交互过程中不同行为可能具有不同的奖励和优势。因此，GSPO-token 允许为不同 Token 设置独立的优势估计 $\hat A_{i,t}$，同时保留 Sequence-level 重要性权重。

其目标函数为：

$$
\begin{aligned}
\mathcal J_{\mathrm{GSPO\text{-}token}}(\theta)
=&\ \mathbb E\left[
\frac{1}{G}\sum_{i=1}^{G}
\frac{1}{|y_i|}\sum_{t=1}^{|y_i|}
\min\left(
s_{i,t}(\theta)\hat A_{i,t},\right.\right.\\
&\left.\left.\qquad
\operatorname{clip}(s_{i,t}(\theta),1-\epsilon,1+\epsilon)
\hat A_{i,t}
\right)
\right].
\end{aligned}
$$

### 3.2 Stop Gradient

GSPO-token 对重要性权重作如下定义：

$$
\boxed{
s_{i,t}(\theta)=
\operatorname{sg}[s_i(\theta)]
\frac{\pi_\theta(y_{i,t}\mid x,y_{i,<t})}
{\operatorname{sg}[\pi_\theta(y_{i,t}\mid x,y_{i,<t})]}
}
$$

其中 $\operatorname{sg}[\cdot]$ 表示 Stop Gradient ：保留前向传播数值，停止反向传播梯度。

令：

$$
p_{i,t}(\theta)=\pi_\theta(y_{i,t}\mid x,y_{i,<t}).
$$

则：

$$
s_{i,t}(\theta)=
\operatorname{sg}[s_i(\theta)]
\frac{p_{i,t}(\theta)}{\operatorname{sg}[p_{i,t}(\theta)]}.
$$

**前向传播：**

$$
s_{i,t}(\theta)=
\operatorname{sg}[s_i(\theta)]\cdot 1=s_i(\theta).
$$

**反向传播：**
$$
\begin{aligned}
\nabla_\theta s_{i,t}(\theta)
&=\operatorname{sg}[s_i(\theta)]
\frac{\nabla_\theta p_{i,t}(\theta)}
{\operatorname{sg}[p_{i,t}(\theta)]}\\
&=\operatorname{sg}[s_i(\theta)]
\nabla_\theta\log p_{i,t}(\theta).
\end{aligned}
$$

### 3.3 梯度分析

仍然忽略 Clipping 和 KL 约束：

$$
\begin{aligned}
\nabla_\theta\mathcal J_{\mathrm{GSPO\text{-}token}}(\theta)
&=\mathbb E\left[
\frac{1}{G}\sum_{i=1}^{G}
\frac{1}{|y_i|}\sum_{t=1}^{|y_i|}
\hat A_{i,t}\nabla_\theta s_{i,t}(\theta)
\right]\\
&=\mathbb E\left[
\frac{1}{G}\sum_{i=1}^{G}
s_i(\theta)\frac{1}{|y_i|}
\sum_{t=1}^{|y_i|}
\hat A_{i,t}
\frac{\nabla_\theta p_{i,t}(\theta)}{p_{i,t}(\theta)}
\right].
\end{aligned}
$$

代入 $s_i(\theta)$ 和 $p_{i,t}(\theta)$：

$$
\boxed{
\begin{aligned}
\nabla_\theta\mathcal J_{\mathrm{GSPO\text{-}token}}(\theta)
=\mathbb E\left[
\frac{1}{G}\sum_{i=1}^{G}
\left(
\frac{\pi_\theta(y_i\mid x)}
{\pi_{\theta_{\mathrm{old}}}(y_i\mid x)}
\right)^{\frac{1}{|y_i|}}
\right.\\
\left.
\qquad\cdot\frac{1}{|y_i|}
\sum_{t=1}^{|y_i|}
\hat A_{i,t}
\nabla_\theta\log\pi_\theta(y_{i,t}\mid x,y_{i,<t})
\right].
\end{aligned}
}
$$

显然，当 $\forall t,\ \hat A_{i,t}=\hat A_i$ 时，GSPO-token 与 GSPO 的目标函数、Clipping 条件和梯度完全一致。

## 参考文献

- Zheng, C., et al. (2025). *Group Sequence Policy Optimization*. [arXiv:2507.18071v2](https://arxiv.org/abs/2507.18071v2).
- Shao, Z., et al. (2024). *DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models*. [arXiv:2402.03300](https://arxiv.org/abs/2402.03300).
- Schulman, J., et al. (2017). *Proximal Policy Optimization Algorithms*. [arXiv:1707.06347](https://arxiv.org/abs/1707.06347).

