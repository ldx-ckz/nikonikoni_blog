---
title: 从零开始的PEFT（一）——LoRA
image: /assets/post-card/post-card-26-v20260818.jpg
cardImagePosition: center 25%
published: 2026-12-08
description: 从全参数微调出发，推导 LoRA 的低秩更新与梯度计算，并分析低秩矩阵的子空间。
tags:
  - LLM
  - DL
  - Fine-tuning
category: LLM
section: notes
author: nikonikoni
draft: false
---

# 从零开始的PEFT（一）——LoRA

## 1. 全参数微调

设已有一个预训练的自回归语言模型 $P_\Phi(y\mid x)$，其中 $\Phi$ 为模型参数，$x$ 为上下文，$y$ 为目标序列。给定下游任务的训练集 $\mathcal Z=\{(x_i,y_i)\}_{i=1}^N$，微调目标为

$$
\max_{\Phi}\sum_{(x,y)\in\mathcal Z}\sum_{t=1}^{|y|}
\log P_\Phi(y_t\mid x,y_{<t}).
$$

记预训练参数为 $\Phi_0$。从 $\Phi_0$ 出发，对负对数似然做梯度下降，得到 $\Phi^*=\Phi_0+\Delta\Phi$。全参数微调中，$|\Delta\Phi|=|\Phi_0|$，这使得每个下游任务都要训练并保存一整套参数更新，成本很高。

## 2. LoRA 的方法

我们希望用一个小参数集 $\theta$ 表示参数变化量 $\Delta\Phi=\Delta\Phi(\theta)$，使 $|\theta|\ll|\Phi_0|$。

先考虑一个简单情形。设 $\Phi_0\in\mathbb R^D$，若存在固定的投影矩阵 $P\in\mathbb R^{D\times m}$，使得 $m\ll D$ 时，参数 $\Phi=\Phi_0+P\theta$ 就能取得较好的下游任务表现，那么只需优化 $\theta\in\mathbb R^m$。

受低维更新的想法启发，LoRA 假设**单个权重矩阵的更新量具有较低的有效秩**。训练时冻结预训练权重 $W_0\in\mathbb R^{d\times k}$，把更新量写为

$$
W=W_0+\Delta W,\qquad \Delta W=BA,\qquad
B\in\mathbb R^{d\times r},\quad A\in\mathbb R^{r\times k},
\quad r\ll\min(d,k).
$$

于是 $\operatorname{rank}(\Delta W)\le r$。只训练 $A,B$，可训练参数量就从 $dk$ 降到 $r(d+k)$。原论文用高斯随机数初始化 $A$，将 $B$ 初始化为零，使训练从 $\Delta W=0$ 开始。实际更新带有缩放系数 $\alpha/r$，以下内容中将其省略。

## 3. 梯度分析

LoRA 减少了可训练参数和显存开销，但权重矩阵的大小仍是 $d\times k$。它怎样减少训练计算量？设输入 $X\in\mathbb R^{b\times d}$，每行对应一个输入向量。前向传播有两种等价写法。

**① 先算权重更新，再乘输入。** 先算 $\Delta W=BA$，再算 $Y=X(W_0+\Delta W)$。记 $G=\partial\mathcal L/\partial Y\in\mathbb R^{b\times k}$，按此顺序反向传播得

$$
\begin{aligned}
\frac{\partial\mathcal L}{\partial W}
  &=X^\top G\in\mathbb R^{d\times k},\\
\frac{\partial\mathcal L}{\partial B}
  &=(X^\top G)A^\top\in\mathbb R^{d\times r},\\
\frac{\partial\mathcal L}{\partial A}
  &=B^\top(X^\top G)\in\mathbb R^{r\times k}.
\end{aligned}
$$

为得到 $A,B$ 的梯度，需要先算出完整的 $X^\top G$。这三次矩阵乘法的复杂度为 $O(bdk+2dkr)$。

**② 先算低秩分支，再与原输出相加。** 令 $Z=XB\in\mathbb R^{b\times r}$，则 $Y=XW_0+ZA$。沿低秩分支反向传播得

$$
\begin{aligned}
\frac{\partial\mathcal L}{\partial A}
  &=Z^\top G=(XB)^\top G\in\mathbb R^{r\times k},\\
\frac{\partial\mathcal L}{\partial Z}
  &=GA^\top\in\mathbb R^{b\times r},\\
\frac{\partial\mathcal L}{\partial B}
  &=X^\top(GA^\top)\in\mathbb R^{d\times r}.
\end{aligned}
$$

这两种方法得到相同的参数梯度，但第二种复杂度为 $O(bdr+2bkr)$，明显小于第一种。所以，LoRA的前向传播应按照第二种方法进行。

## 4. 权重矩阵与秩的选择

对一个方阵 $W\in\mathbb R^{d\times d}$ 使用 LoRA，可训练参数量为 $2dr$。假设 Transformer 有 $L$ 层，每层对 $p$ 个这样的矩阵使用相同的秩 $r$，则

$$
N_{\mathrm{LoRA}}=2Lpdr.
$$

当 $L,d$ 给定时，固定参数预算就等价于固定 $pr$。可以只修改少数矩阵，给每个矩阵较大的 $r$；也可以修改更多矩阵，给每个矩阵较小的 $r$。在 GPT-3 的 WikiSQL 实验中，只修改 $W_q$、取 $r=8$，验证准确率为 $70.4\%$；同时修改 $W_q,W_v$、各取 $r=4$，同一预算下达到 $73.7\%$。

若固定修改的矩阵，增大 $r$ 又意味着什么？把更新量展开为

$$
\Delta W=BA=\sum_{i=1}^r b_i a_i^\top,
$$

其中 $b_i$ 是 $B$ 的第 $i$ 列，$a_i^\top$ 是 $A$ 的第 $i$ 行。每一项的秩至多为 $1$。定义 $\mathcal S_r=\{\Delta W:\operatorname{rank}(\Delta W)\le r\}$，则 $\mathcal S_1\subseteq\mathcal S_2\subseteq\cdots\subseteq\mathcal S_d$，因此

$$
\min_{\Delta W\in\mathcal S_{r+1}}\mathcal L(W_0+\Delta W)
\le
\min_{\Delta W\in\mathcal S_r}\mathcal L(W_0+\Delta W).
$$

较大的 $r$ 能表示更多更新，理论上可达到的最小训练损失也更低或相同。接下来，我们来说明，较大的 $r$ 带来的性能提升往往比较微弱。

## 5. 子空间分析

取输入矩阵 $X$ 的一行 $x\in\mathbb R^{1\times d}$。将第 $\Delta W$ 左乘 $x$，得到

$$
\Delta h=x\Delta W=(xB)A=\sum_{i=1}^{r}(xb_i)\,a_i^\top.
$$

其中 $b_i$ 是 $B$ 的第 $i$ 列，$a_i^\top$ 是 $A$ 的第 $i$ 行。系数 $xb_i$ 取决于输入在 $b_i$ 方向上的分量，$a_i^\top$ 给出相应的输出方向。于是输入、输出两侧的子空间分别为

$$
S_B=\operatorname{Col}(B)\subseteq\mathbb R^d,\qquad
S_A=\operatorname{Row}(A)\subseteq\mathbb R^k.
$$

若 $x^\top\perp S_B$，则所有 $xb_i=0$，从而 $\Delta h=0$。对任意输入，$\Delta h$ 都是 $A$ 各行的线性组合，因此始终属于 $S_A$。

为了找出 $B$ 的主要输入方向，对 $B$ 作奇异值分解，

$$
B=U\Sigma V^\top=\sum_{p=1}^{r}\sigma_p u_p v_p^\top,\qquad
U=[u_1,\ldots,u_r]\in\mathbb R^{d\times r},\qquad
\sigma_1\ge\cdots\ge\sigma_r\ge0.
$$

于是 $xB=\sum_{p=1}^r\sigma_p(xu_p)v_p^\top$。当输入为 $x=u_p^\top$ 时，$xB=\sigma_p v_p^\top$，长度为 $\sigma_p$。因此，取 $U_B^i=[u_1,\ldots,u_i]$，其列空间就是 $B$ 的前 $i$ 个左奇异向量张成的输入子空间。

设 $U=[u_1,\ldots,u_i]\in\mathbb R^{d\times i}$、$V=[v_1,\ldots,v_j]\in\mathbb R^{d\times j}$ 分别是两个子空间的正交归一基。由于 $VV^\top$ 是到 $\operatorname{Col}(V)$ 的正交投影，

$$
\begin{aligned}
\|U^\top V\|_F^2
&=\sum_{p=1}^{i}\sum_{q=1}^{j}(u_p^\top v_q)^2\\
&=\sum_{p=1}^{i}\|VV^\top u_p\|_2^2
=\sum_{p=1}^{i}\|\operatorname{Proj}_{\operatorname{Col}(V)}u_p\|_2^2.
\end{aligned}
$$

用较小的维数归一化，得到子空间相似度

$$
\phi(U,V)=\frac{\|U^\top V\|_F^2}{\min(i,j)}\in[0,1].
$$

$\phi=0$ 表示两个子空间正交；$\phi=1$ 表示较小的子空间完全包含在较大的子空间中。

论文比较 $r=8$ 与 $r=64$ 时的两次训练，两次训练使用同一个下游任务。实验中，最大的奇异值所对应的方向重叠最明显，其余方向的重叠较弱。这说明高秩 LoRA 虽能表示更多更新，但对该任务有用的方向可能只有少数几个。

## 参考文献

1. Edward J. Hu 等. [LoRA: Low-Rank Adaptation of Large Language Models](https://arxiv.org/abs/2106.09685). ICLR 2022.
2. 苏剑林. [梯度视角下的LoRA：简介、分析、猜测及推广](https://kexue.fm/archives/9590). 科学空间，2023 年 4 月 17 日。
