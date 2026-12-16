---
title: From PPO to GRPO
image: /assets/post-card/post-card-36-v20260819.jpg
cardImagePosition: center 25%
published: 2026-12-15
description: 从 PPO 出发，基于策略梯度理论推导 GRPO 的组相对优势估计，从而理解其优化目标、KL 正则化及迭代训练机制。
tags:
  - RLHF
  - GRPO
  - Post-training
category: LLM
section: notes
author: nikonikoni
---

# From PPO to GRPO

## 1. PPO for LLMs

将 LLM 的自回归生成过程视为一个 MDP。给定问题 $q$，在第 $t$ 个时间步，状态为 $s_t=(q,o_{<t})$，动作为 $a_t=o_t$，生成完整回答 $o$ 即完成一个 Episode。

将 PPO 应用于 LLM，其策略优化目标为：

$$
\mathcal J_{\mathrm{PPO}}(\theta)
=\mathbb E_{\substack{q\sim P(Q)\\o\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid q)}}
\left[
\frac{1}{|o|}\sum_{t=1}^{|o|}
\min\left(
\rho_t(\theta)\hat A_t,
\operatorname{clip}(\rho_t(\theta),1-\epsilon,1+\epsilon)\hat A_t
\right)
\right].
$$

其中，$P(Q)$ 为训练问题的分布，$|o|$ 为回答的 token 数，$\hat A_t$ 为第 $t$ 个 token 的优势估计，$\rho_t(\theta)$ 为当前策略与旧策略的概率比率：

$$
\rho_t(\theta)=
\frac{\pi_\theta(o_t\mid q,o_{<t})}
{\pi_{\theta_{\mathrm{old}}}(o_t\mid q,o_{<t})}.
$$

### 1.1 KL 约束

RLHF 中通常以 Reward Model 的输出 $r_\phi$ 作为任务奖励。然而，$r_\phi$ 只是对人类真实偏好的近似。若一味追求最大化 $r_\phi$，模型可能利用奖励模型的缺陷获得更高的奖励，即 **Reward Hacking**，从而导致奖励过度优化。

因此，引入参考模型 $\pi_{\mathrm{ref}}$，通常将其设为初始 SFT 模型，即 $\pi_{\mathrm{ref}}=\pi_{\mathrm{SFT}}$。对于给定问题 $q$，将原本的奖励最大化目标修改为：

$$
\max_\theta\ \mathbb E_{o\sim\pi_\theta(\cdot\mid q)}[r_\phi(q,o)]
$$

$$
\Downarrow
$$

$$
\max_\theta\left\{
\mathbb E_{o\sim\pi_\theta(\cdot\mid q)}[r_\phi(q,o)]
-\beta D_{\mathrm{KL}}\bigl(\pi_\theta(\cdot\mid q)\|\pi_{\mathrm{ref}}(\cdot\mid q)\bigr)
\right\}.
$$

其中，$\beta$ 为 KL 惩罚系数。该正则项用于限制当前策略对参考策略的过度偏离，而 PPO 的 Clipping 则限制相对于旧策略的单轮更新。

根据 LLM 的自回归性质，序列概率可以分解为各 token 的条件概率之积，因此：

$$
\log\frac{\pi_\theta(o\mid q)}{\pi_{\mathrm{ref}}(o\mid q)}
=\sum_{t=1}^{|o|}
\log\frac{\pi_\theta(o_t\mid q,o_{<t})}
{\pi_{\mathrm{ref}}(o_t\mid q,o_{<t})}.
$$

于是，可以将 KL 惩罚分配到每个 token 的奖励中：

$$
r_t=r_\phi(q,o_{\leq t})-
\beta\log\frac{\pi_\theta(o_t\mid q,o_{<t})}
{\pi_{\mathrm{ref}}(o_t\mid q,o_{<t})}.
$$

在实际 Rollout 中，上式的 $\pi_\theta$ 对应采样时的策略 $\pi_{\theta_{\mathrm{old}}}$，所得奖励在本批次的策略更新中保持固定。

### 1.2 优势估计

接着，利用 Critic 网络 $V_\psi$ 和上述奖励序列，通过 GAE 计算优势：

$$
\delta_t=r_t+\gamma V_\psi(s_{t+1})-V_\psi(s_t),
$$

$$
\hat A_t^{\mathrm{GAE}}
=\sum_{l=0}^{|o|-t}(\gamma\lambda)^l\delta_{t+l}.
$$

其中，$\gamma$ 为折扣因子，$\lambda$ 为 GAE 参数，终止状态的价值取零。

### 1.3 PPO 的局限性

1. Critic 通常是与 Actor 规模相当的另一模型，带来额外的显存与计算开销，因此考虑在不训练 Critic 的情况下进行优势估计。
2. LLM 的状态 $s_t=(q,o_{<t})$ 对应任意生成前缀，状态空间巨大、回答长度不定。在 Outcome Supervision 下，任务奖励通常仅在生成结束时提供，使得 Critic 对各中间状态价值的估计更加困难。

## 2. Group Relative Advantage Estimation

### 2.1 Group Sampling

GRPO 不再训练 Critic，而是对同一个问题 $q$，从旧策略中独立采样一组回答：

$$
 o_1,\ldots,o_G\overset{\mathrm{i.i.d.}}{\sim}\pi_{\theta_{\mathrm{old}}}(\cdot\mid q),
$$

其中，$G>1$ 为 Group Size。在 Outcome Supervision 下，利用奖励模型（或可验证奖励函数）对完整回答进行评分：

$$
R_i=R(q,o_i),\qquad \boldsymbol R=(R_1,\ldots,R_G).
$$

原始 GRPO 通过组内奖励的均值和标准差构造优势估计：

$$
\boxed{
\hat A_{i,t}=\frac{R_i-\bar R}{\sigma_R}
},\qquad
\bar R=\frac1G\sum_{j=1}^G R_j,\quad
\sigma_R=\operatorname{std}(\boldsymbol R).
$$

与 PPO 不同，同一回答中的所有 token 共享相同的优势估计。下面解释为什么可以采用这种回答级的 MC 估计，以及组均值为何能够替代 Critic。

### 2.2 重新审视策略梯度

为单独分析任务奖励对应的策略梯度，暂时令 $\beta=0$、$\gamma=1$。定义完整回答的回报：

$$
R(q,o)=\sum_{t=1}^{|o|}r_t.
$$

则强化学习的原始优化目标为：

$$
\mathcal J(\theta)=\mathbb E_{\substack{q\sim P(Q)\\o\sim\pi_\theta(\cdot\mid q)}}[R(q,o)].
$$

固定问题 $q$，利用 Log-derivative Trick：

$$
\begin{aligned}
\nabla_\theta\mathcal J_q(\theta)
&=\nabla_\theta\sum_o\pi_\theta(o\mid q)R(q,o)\\
&=\sum_o R(q,o)\pi_\theta(o\mid q)\nabla_\theta\log\pi_\theta(o\mid q)\\
&=\mathbb E_{o\sim\pi_\theta(\cdot\mid q)}
\left[R(q,o)\nabla_\theta\log\pi_\theta(o\mid q)\right].
\end{aligned}
$$

利用自回归概率分解：

$$
\pi_\theta(o\mid q)=\prod_{t=1}^{|o|}\pi_\theta(o_t\mid q,o_{<t}),
$$

得到逐 token 的策略梯度：

$$
\boxed{
\nabla_\theta\mathcal J(\theta)
=\mathbb E_{q,o}\left[
\sum_{t=1}^{|o|} R(q,o)\nabla_\theta\log\pi_\theta(o_t\mid s_t)
\right]
}.
$$

因此，使用完整回答的回报作为每个 token 的梯度系数是可行的。

当前动作不会影响已经获得的奖励。定义过去的回报 $C_t$ 与未来回报 $G_t$：

$$
C_t=\sum_{k=1}^{t-1}r_k,\qquad G_t=\sum_{k=t}^{|o|}r_k,\qquad R(q,o)=C_t+G_t.
$$

对于给定状态 $s_t$，$C_t$ 不依赖于当前动作 $o_t$，故：

$$
\begin{aligned}
\mathbb E_{o_t\sim\pi_\theta(\cdot\mid s_t)}
\left[C_t\nabla_\theta\log\pi_\theta(o_t\mid s_t)\right]
&=C_t\sum_{o_t}\nabla_\theta\pi_\theta(o_t\mid s_t)\\
&=C_t\nabla_\theta 1=0.
\end{aligned}
$$

由此可以在期望意义下去除过去的奖励，得到：

$$
\nabla_\theta\mathcal J(\theta)
=\mathbb E_{q,o}\left[\sum_{t=1}^{|o|}G_t\nabla_\theta\log\pi_\theta(o_t\mid s_t)\right].
$$

为降低 MC 策略梯度的估计方差，可以引入不依赖于当前动作的 Baseline $b(s_t)$。同理：

$$
\begin{aligned}
\mathbb E_{o_t\sim\pi_\theta(\cdot\mid s_t)}
\left[b(s_t)\nabla_\theta\log\pi_\theta(o_t\mid s_t)\right]
&=b(s_t)\nabla_\theta\sum_{o_t}\pi_\theta(o_t\mid s_t)\\
&=0.
\end{aligned}
$$

于是：

$$
\boxed{
\nabla_\theta\mathcal J(\theta)=\mathbb E_{q,o}\left[
\sum_{t=1}^{|o|}(G_t-b(s_t))\nabla_\theta\log\pi_\theta(o_t\mid s_t)
\right]
}.
$$

PPO 通常选择 $b(s_t)=V^\pi(s_t)$，通过 Critic 近似状态价值，并利用 GAE 估计优势。但策略梯度理论并不要求 Baseline 必须等于状态价值函数，只要求它在给定状态下不依赖于当前采样动作。

### 2.3 Answer-level Advantage

在 Outcome Supervision 下，任务奖励仅在回答生成结束时提供：

$$
r_t=\begin{cases}
0,&t<|o|,\\
R(q,o),&t=|o|.
\end{cases}
$$

由于 $\gamma=1$，各 token 的 Reward-to-go 均为最终奖励：

$$
G_t=\sum_{k=t}^{|o|}r_k=R(q,o),\qquad 1\leq t\leq |o|.
$$

GRPO 不再估计每个生成前缀对应的价值，而是采用只依赖问题 $q$ 的 Question-level Baseline：

$$
b(q)=V^{\pi_\theta}(q)=\mathbb E_{o\sim\pi_\theta(\cdot\mid q)}[R(q,o)].
$$

由于 $q$ 在整个生成过程中保持不变，该 Baseline 不依赖于任何当前采样的 token。因此：

$$
\boxed{
\nabla_\theta\mathcal J(\theta)=\mathbb E_{q,o}\left[
\sum_{t=1}^{|o|}\big(R(q,o)-V^{\pi_\theta}(q)\big)
\nabla_\theta\log\pi_\theta(o_t\mid s_t)
\right]
}.
$$

同一回答中的所有 token 因而可以共享相同的优势系数 $R(q,o)-V^{\pi_\theta}(q)$。

### 2.4 MC Estimation of Group Baseline

问题级价值函数仍然未知，因此可以通过组内 MC 采样进行估计。先考虑 on-policy 情形，即 $o_1,\ldots,o_G$ 独立采样自 $\pi_\theta(\cdot\mid q)$。

$$
\hat V^{\pi_\theta}(q)=\bar R=\frac1G\sum_{j=1}^G R_j.
$$

在给定问题 $q$ 的条件下：

$$
\begin{aligned}
\mathbb E[\bar R\mid q]&=\frac1G\sum_{j=1}^G\mathbb E[R_j\mid q]\\
&=V^{\pi_\theta}(q),\\
\operatorname{Var}(\bar R\mid q)&=\frac{\operatorname{Var}(R\mid q)}G.
\end{aligned}
$$

组均值是问题级价值函数的无偏 MC 估计，且随着 $G$ 增大，其方差降低。由此得到未标准化的组相对优势：

$$
\tilde A_i=R_i-\bar R.
$$

### 2.5 Group Baseline and RLOO

REINFORCE Leave-One-Out（RLOO）利用除当前回答之外的其他 $G-1$ 个回答估计 Baseline：

$$
b_{-i}(q)=\frac1{G-1}\sum_{j\ne i}R_j,\qquad
\hat A_i^{\mathrm{RLOO}}=R_i-b_{-i}(q).
$$

记完整回答的对数概率梯度为：

$$
u_i=\nabla_\theta\log\pi_\theta(o_i\mid q)=\sum_{t=1}^{|o_i|}\nabla_\theta\log\pi_\theta(o_{i,t}\mid q,o_{i,<t}).
$$

由于组内回答在给定问题后独立采样，$b_{-i}(q)$ 与当前回答独立，且 $\mathbb E[u_i\mid q]=0$，因此：

$$
\begin{aligned}
\mathbb E[b_{-i}(q)u_i\mid q]
&=\mathbb E[b_{-i}(q)\mid q]\,\mathbb E[u_i\mid q]=0,\\
\mathbb E[\hat A_i^{\mathrm{RLOO}}u_i\mid q]
&=\mathbb E[R_i u_i\mid q]=\nabla_\theta\mathcal J_q(\theta).
\end{aligned}
$$

因此，RLOO 在上述 on-policy 条件下提供无偏的 MC 策略梯度估计。另一方面，组相对优势可以写为：

$$
\begin{aligned}
\tilde A_i
&=R_i-\frac1G\sum_{j=1}^G R_j\\
&=\frac{G-1}{G}\left(R_i-\frac1{G-1}\sum_{j\ne i}R_j\right)\\
&=\frac{G-1}{G}\hat A_i^{\mathrm{RLOO}}.
\end{aligned}
$$

定义未标准化的组策略梯度估计量：

$$
\hat g_{\mathrm{group}}=\frac1G\sum_{i=1}^G\tilde A_i u_i.
$$

则有：

$$
\boxed{
\mathbb E[\hat g_{\mathrm{group}}]=\frac{G-1}{G}\nabla_\theta\mathcal J(\theta)
}.
$$

当 Group Size 固定时，乘以 $G/(G-1)$ 即可得到严格无偏的估计量。所以可以使用组均值构造相对优势。

## 3. GRPO Objective

### 3.1 目标函数

上一节的推导考虑的是 on-policy 策略梯度，而实际训练希望重复利用同一批 Rollout 数据。设采样策略为 $\pi_{\theta_{\mathrm{old}}}$，固定采样回答及其优势系数，引入逐 token 概率比率：

$$
\rho_{i,t}(\theta)=\frac{\pi_\theta(o_{i,t}\mid q,o_{i,<t})}{\pi_{\theta_{\mathrm{old}}}(o_{i,t}\mid q,o_{i,<t})}.
$$

暂时使用未标准化优势 $\tilde A_i$，构造未裁剪的代理目标：

$$
\mathcal J_{\mathrm{CPI}}(\theta)=\mathbb E_{\mathrm{old}}\left[\frac1G\sum_{i=1}^G\sum_{t=1}^{|o_i|}\rho_{i,t}(\theta)\tilde A_i\right],
$$

其中 $\mathbb E_{\mathrm{old}}$ 表示对问题分布与旧策略采样回答的期望。由于

$$
\nabla_\theta\rho_{i,t}(\theta)=\rho_{i,t}(\theta)\nabla_\theta\log\pi_\theta(o_{i,t}\mid q,o_{i,<t}),
$$

在 $\theta=\theta_{\mathrm{old}}$ 时，$\rho_{i,t}=1$，该代理目标的梯度与上一节的组策略梯度一致：

$$
\left.\nabla_\theta\mathcal J_{\mathrm{CPI}}(\theta)\right|_{\theta=\theta_{\mathrm{old}}}
=\mathbb E_{\mathrm{old}}\left[\frac1G\sum_{i=1}^G\tilde A_i u_i\right].
$$

进一步引入 PPO 的 Clipping 。原始 GRPO 在此基础上使用标准化后的组相对优势，对每条回答内部的 token 求平均，并将 KL 惩罚从奖励移至优化目标中：

$$
\begin{aligned}
\mathcal J_{\mathrm{GRPO}}(\theta)
={}&\mathbb E_{\substack{q\sim P(Q)\\\{o_i\}_{i=1}^G\sim\pi_{\theta_{\mathrm{old}}}(\cdot\mid q)}}
\left[\frac1G\sum_{i=1}^G\frac1{|o_i|}\sum_{t=1}^{|o_i|}
\left\{\vphantom{\frac11}\right.\right.\\
&\quad\min\left(
\rho_{i,t}(\theta)\hat A_{i,t},
\operatorname{clip}(\rho_{i,t}(\theta),1-\epsilon,1+\epsilon)\hat A_{i,t}
\right)\\
&\quad\left.\left.-\beta\widehat D_{\mathrm{KL},i,t}\right\}\right].
\end{aligned}
$$

其中，$o_{i,t}$ 为第 $i$ 个回答的第 $t$ 个 token，$|o_i|$ 为该回答的长度，且

$$
\rho_{i,t}(\theta)=
\frac{\pi_\theta(o_{i,t}\mid q,o_{i,<t})}
{\pi_{\theta_{\mathrm{old}}}(o_{i,t}\mid q,o_{i,<t})}.
$$

$\widehat D_{\mathrm{KL},i,t}$ 为当前策略与参考策略在该 token 的状态下的 KL 散度估计量。

### 3.2 KL 散度的估计

不同于 PPO 奖励中使用的对数概率比，GRPO 使用如下 KL 散度估计量：

$$
\boxed{
\widehat D_{\mathrm{KL},i,t}
=\frac{\pi_{\mathrm{ref}}(o_{i,t}\mid q,o_{i,<t})}
{\pi_\theta(o_{i,t}\mid q,o_{i,<t})}
-\log\frac{\pi_{\mathrm{ref}}(o_{i,t}\mid q,o_{i,<t})}
{\pi_\theta(o_{i,t}\mid q,o_{i,<t})}-1
}.
$$

固定状态 $s=(q,o_{i,<t})$，简记当前策略分布为 $p(x)=\pi_\theta(x\mid s)$，参考策略分布为 $h(x)=\pi_{\mathrm{ref}}(x\mid s)$。假设两分布具有共同的完整支持，且 $x\sim p$。证明其为 KL 散度的无偏估计量：

$$
\mathbb E_{x\sim p}\left[\frac{h(x)}{p(x)}\right]
=\sum_x p(x)\frac{h(x)}{p(x)}
=\sum_x h(x)=1,
$$

即

$$
\mathbb E_{x\sim p}\left[\frac{h(x)}{p(x)}-1\right]=0.
$$

因此，

$$
\begin{aligned}
\mathbb E_{x\sim p}\left[\frac{h(x)}{p(x)}-\log\frac{h(x)}{p(x)}-1\right]
&=\mathbb E_{x\sim p}\left[\log\frac{p(x)}{h(x)}\right]\\
&=D_{\mathrm{KL}}(p\|h).
\end{aligned}
$$

## 4. Iterative GRPO

随着策略模型不断优化，原有奖励模型可能难以准确评价新的回答分布。Iterative GRPO 因此周期性地更新奖励模型，并将最新策略复制为新的参考模型。

**Algorithm 1：Iterative Group Relative Policy Optimization**

**输入：** 初始策略模型 $\pi_{\theta_{\mathrm{init}}}$、奖励模型 $r_\phi$、问题数据集 $\mathcal D$、超参数 $\epsilon,\beta,\mu$，以及外层迭代次数 $I$、采样步数 $M$ 和组大小 $G$。

1. 初始化策略模型：$\pi_\theta\leftarrow\pi_{\theta_{\mathrm{init}}}$。
2. **For** iteration $=1,\ldots,I$ **do**：
   1. 更新参考模型：$\pi_{\mathrm{ref}}\leftarrow\pi_\theta$，并在本轮外层迭代中冻结。
   2. **For** step $=1,\ldots,M$ **do**：
      1. 从 $\mathcal D$ 中采样一批问题 $\mathcal D_b$。
      2. 同步旧策略：$\pi_{\theta_{\mathrm{old}}}\leftarrow\pi_\theta$。
      3. 对每个 $q\in\mathcal D_b$，从旧策略采样 $G$ 个回答。
      4. 利用奖励模型 $r_\phi$ 计算各回答的奖励。
      5. 通过 Group Relative Advantage Estimation 计算各 token 的优势 $\hat A_{i,t}$。
      6. **For** GRPO iteration $=1,\ldots,\mu$ **do**：固定本批采样回答、旧策略与优势估计，最大化 $\mathcal J_{\mathrm{GRPO}}(\theta)$，更新当前策略模型。以梯度上升为例：

         $$
         \theta\leftarrow\theta+\alpha\nabla_\theta\mathcal J_{\mathrm{GRPO}}(\theta).
         $$

         **End For**

      **End For**

   3. 基于最新策略生成的新数据，通过 Replay Mechanism 持续训练奖励模型 $r_\phi$。

   **End For**

**输出：** 优化后的策略模型 $\pi_\theta$。
