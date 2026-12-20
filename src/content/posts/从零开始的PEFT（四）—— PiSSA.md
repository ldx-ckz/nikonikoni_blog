---
title: 从零开始的PEFT（四）—— PiSSA
image: /assets/post-card/post-card-31-v20260819.jpg
cardImagePosition: center 25%
published: 2026-12-19
description: 从 LoRA 的随机初始化局限性出发，分析 PiSSA 基于SVD的训练机制、梯度更新特性及 QPiSSA 的量化优势。
tags:
  - Fine-tuning
  - PiSSA
category: LLM
section: notes
author: nikonikoni
draft: false
---

# 从零开始的PEFT（四）—— PiSSA

## 1. LoRA 的局限性

设预训练权重矩阵 $W\in\mathbb R^{m\times n}$，LoRA 的前向传播为：

$$
Y=XW'=X(W+AB)
$$

其中 $A\in\mathbb R^{m\times r}$，$B\in\mathbb R^{r\times n}$，$r\ll\min(m,n)$。冻结 $W$，初始化 $A_{0,ij}\overset{\mathrm{i.i.d.}}{\sim}\mathcal N(0,\tau^2)$，$B_0=0$，使得初始有效权重 $W'_0=W$。

记有效权重的梯度为：

$$
G:=\nabla_{W'}\mathcal L=X^\top\nabla_Y\mathcal L
$$

由链式法则可得：

$$
\begin{cases}
\nabla_A\mathcal L=GB^\top\\
\nabla_B\mathcal L=A^\top G
\end{cases}
\quad\Longrightarrow\quad
\begin{cases}
\left.\nabla_A\mathcal L\right|_{t=0}=0\\
\left.\nabla_B\mathcal L\right|_{t=0}=A_0^\top G
\end{cases}
$$

为便于分析，我们接下来均以普通梯度下降为例，学习率均为 $\eta$。那么，第一次更新后：

$$
A_1=A_0,\qquad B_1=-\eta A_0^\top G
$$

因此，LoRA 与全量微调（FT）的首次权重更新分别为：

$$
\boxed{
\Delta W_1^{\mathrm{LoRA}}=-\eta A_0A_0^\top G
}
\qquad
\boxed{
\Delta W_1^{\mathrm{FT}}=-\eta G
}
$$

由于 $\operatorname{rank}(A_0A_0^\top)\leq r$，LoRA 的首次更新被限制在随机矩阵 $A_0$ 的列空间内，且这一空间并未利用预训练权重 $W$ 的信息。

由此我们设想：能否在训练开始时，直接从预训练权重 $W$ 中提取对其线性变换贡献较大的低秩部分，对其进行微调，从而缓解随机初始化带来的更新限制？

这便是 PiSSA 的基本思想。

## 2. PiSSA 的训练机制

### 2.1 奇异值分解（SVD）

对预训练权重矩阵 $W$ 进行奇异值分解：

$$
W=U\Sigma V^\top
=\sum_{i=1}^{p}\sigma_i u_i v_i^\top
$$

其中 $p=\min(m,n)$，$U,V$ 的列向量分别为左右奇异向量，$\sigma_1\geq\sigma_2\geq\cdots\geq\sigma_p\geq0$ 为奇异值。

对于输入行向量 $x$，有：

$$
xW=\sum_{i=1}^{p}\sigma_i(xu_i)v_i^\top
$$

即输入在 $u_i$ 方向上的分量被映射到 $v_i$ 方向，并放大 $\sigma_i$ 倍。因此，$\sigma_i$ 越大，$W$ 对应方向的线性变换作用越强。

取前 $r$ 个奇异成分，将 $W$ 分解为主成分矩阵与残差矩阵：

$$
W=
\underbrace{\sum_{i=1}^{r}\sigma_i u_i v_i^\top}_{W_{\mathrm{pri}}}
+
\underbrace{\sum_{i=r+1}^{p}\sigma_i u_i v_i^\top}_{W_{\mathrm{res}}}
$$

$W_{\mathrm{pri}}$ 对应较大的奇异值，$W_{\mathrm{res}}$ 对应剩余较小的奇异值。

根据 Eckart–Young–Mirsky 定理，截断 SVD 得到的 $W_{\mathrm{pri}}$ 是 Frobenius 范数下的最优秩不超过 $r$ 的近似：

$$
W_{\mathrm{pri}}\in
\underset{\operatorname{rank}(M)\leq r}{\arg\min}
\|W-M\|_F
$$

其近似误差为：

$$
\|W-W_{\mathrm{pri}}\|_F^2
=\|W_{\mathrm{res}}\|_F^2
=\sum_{i=r+1}^{p}\sigma_i^2
$$

### 2.2 初始化与训练

令 $U_r,V_r$ 为前 $r$ 个左右奇异向量构成的矩阵，$\Sigma_r=\operatorname{diag}(\sigma_1,\ldots,\sigma_r)$。PiSSA 初始化低秩矩阵：

$$
\boxed{
A_0=U_r\Sigma_r^{1/2},\qquad
B_0=\Sigma_r^{1/2}V_r^\top
}
$$

于是：

$$
A_0B_0=U_r\Sigma_rV_r^\top=W_{\mathrm{pri}}
$$

冻结残差矩阵 $W_{\mathrm{res}}=W-A_0B_0$，仅训练 $A,B$，前向传播为：

$$
\boxed{
Y=X(W_{\mathrm{res}}+AB)
}
$$

初始化时，$W'_0=W_{\mathrm{res}}+A_0B_0=W$，与 LoRA 一样保持预训练模型的初始输出不变。

不同之处在于，LoRA 的 adapter 从随机矩阵与零矩阵开始学习，而 PiSSA 的 adapter 已包含 $W$ 的主要奇异成分。

### 2.3 权重更新的秩

PiSSA 在第 $t$ 步相对于预训练权重 $W$ 的更新为：

$$
\Delta W_{\mathrm{PiSSA}}
=W_{\mathrm{res}}+A_tB_t-W
=A_tB_t-A_0B_0
$$

由矩阵秩的性质：

$$
\operatorname{rank}(\Delta W_{\mathrm{PiSSA}})
\leq\operatorname{rank}(A_tB_t)
+\operatorname{rank}(A_0B_0)
\leq 2r
$$

相比之下，$\operatorname{rank}(\Delta W_{\mathrm{LoRA}})\leq r$。因此，在可训练参数量相同的情况下，PiSSA 的权重更新具有更高的秩上界。

同时，可以将 PiSSA 的权重更新改写为：

$$
\Delta W_{\mathrm{PiSSA}}
=
\underbrace{
\begin{bmatrix}A_t&A_0\end{bmatrix}
}_{\widetilde A}
\underbrace{
\begin{bmatrix}B_t\\-B_0\end{bmatrix}
}_{\widetilde B}
$$

其中 $\widetilde A\in\mathbb R^{m\times 2r}$，$\widetilde B\in\mathbb R^{2r\times n}$，于是：

$$
W'=W+\widetilde A\widetilde B
$$

即训练后的 PiSSA 可以视为秩参数为 $2r$ 的 LoRA adapter 。

## 3. PiSSA 的梯度分析

### 3.1 初始权重更新

PiSSA 与 LoRA 的矩阵梯度形式相同，但由于初始化方式不同，在 $t=0$ 时：

$$
\begin{cases}
\left.\nabla_A\mathcal L\right|_{t=0}
=GV_r\Sigma_r^{1/2}\\
\left.\nabla_B\mathcal L\right|_{t=0}
=\Sigma_r^{1/2}U_r^\top G
\end{cases}
$$

两者均可在第一次迭代时获得非零梯度，而 LoRA 初始化时只有 $B$ 获得非零梯度。

为进一步分析权重更新方向，设一次梯度下降后：

$$
A'=A-\eta GB^\top,\qquad
B'=B-\eta A^\top G
$$

则有效权重的单步变化为：

$$
\begin{aligned}
\delta W
&=A'B'-AB\\
&=-\eta(AA^\top G+GB^\top B)
+\eta^2GB^\top A^\top G\\
&\approx-\eta(AA^\top G+GB^\top B)
\end{aligned}
$$

忽略学习率的二阶项，代入 PiSSA 的初始化矩阵，可得首次更新：

$$
\begin{aligned}
\delta W_{\mathrm{PiSSA}}
&\approx-\eta
\left(U_r\Sigma_rU_r^\top G+
GV_r\Sigma_rV_r^\top\right)\\
&=-\eta\sum_{i=1}^{r}\sigma_i
\left(u_i u_i^\top G+Gv_i v_i^\top\right)
\end{aligned}
$$

其中，$u_i u_i^\top G$ 将梯度的列向量投影到左奇异向量方向，$Gv_i v_i^\top$ 将梯度的行向量投影到右奇异向量方向，两者均由对应的奇异值 $\sigma_i$ 加权。

### 3.2 奇异向量坐标系下的更新

将 $U,V$ 分别补全为正交基：

$$
\bar U=[u_1,\ldots,u_m]\in\mathbb R^{m\times m},
\qquad
\bar V=[v_1,\ldots,v_n]\in\mathbb R^{n\times n}
$$

定义梯度在该坐标系下的表示：

$$
\widetilde G=\bar U^\top G\bar V,
\qquad
\widetilde G_{ij}=u_i^\top Gv_j
$$

相应地，原始梯度可以展开为：

$$
G=\sum_{i=1}^{m}\sum_{j=1}^{n}
\widetilde G_{ij}u_iv_j^\top
$$

令 $\delta\widetilde W=\bar U^\top\delta W\bar V$，并定义对角矩阵：

$$
\begin{aligned}
D_U&=\operatorname{diag}(\sigma_1,\ldots,\sigma_r,0,\ldots,0)
\in\mathbb R^{m\times m}\\
D_V&=\operatorname{diag}(\sigma_1,\ldots,\sigma_r,0,\ldots,0)
\in\mathbb R^{n\times n}
\end{aligned}
$$

因此 $U_r\Sigma_r U_r^\top=\bar U D_U\bar U^\top$，$V_r\Sigma_rV_r^\top=\bar V D_V\bar V^\top$。将 PiSSA 的首次更新表示在奇异向量基下：

$$
\begin{aligned}
\delta\widetilde W_{\mathrm{PiSSA}}
&\approx-\eta\bar U^\top
\left(\bar U D_U\bar U^\top G+
G\bar V D_V\bar V^\top\right)\bar V\\
&=-\eta(D_U\widetilde G+\widetilde G D_V)
\end{aligned}
$$

令截断奇异值：

$$
\widehat\sigma_k=
\begin{cases}
\sigma_k,&k\leq r\\
0,&k>r
\end{cases}
$$

则每一个梯度分量的权重更新为：

$$
\boxed{
\delta\widetilde W^{\mathrm{PiSSA}}_{ij}
\approx-\eta(\widehat\sigma_i+\widehat\sigma_j)
\widetilde G_{ij}
}
$$

由此可见：

- 当 $i,j\leq r$ 时，梯度分量同时获得左右奇异值的加权。
- 当仅一侧下标不超过 $r$ 时，该梯度分量仍然可以得到更新。
- 当 $i,j>r$ 时，该分量的初始一阶更新为零。

### 3.3 与 LoRA 对比

回顾 LoRA 的首次权重更新：

$$
\delta W_{\mathrm{LoRA}}=-\eta A_0A_0^\top G
$$

令 $R=\bar U^\top A_0\in\mathbb R^{m\times r}$，将其转换到同一坐标系：

$$
\begin{aligned}
\delta\widetilde W_{\mathrm{LoRA}}
&=-\eta\bar U^\top A_0A_0^\top G\bar V\\
&=-\eta(\bar U^\top A_0)(A_0^\top\bar U)
(\bar U^\top G\bar V)\\
&=-\eta RR^\top\widetilde G
\end{aligned}
$$

由于 $A_0$ 的元素独立同分布于 $\mathcal N(0,\tau^2)$，且 $\bar U$ 为正交矩阵，$R$ 的每一列仍服从 $\mathcal N(0,\tau^2 I_m)$，各列相互独立。

于是：

$$
\mathbb E[(RR^\top)_{ij}]
=\sum_{k=1}^{r}\mathbb E[R_{ik}R_{jk}]
=\begin{cases}
r\tau^2,&i=j\\
0,&i\neq j
\end{cases}
$$

即 $\mathbb E[RR^\top]=r\tau^2I_m$。由于初始化时有效权重不变，在固定输入和梯度 $G$ 的条件下：

$$
\boxed{
\mathbb E[\delta\widetilde W^{\mathrm{LoRA}}_{ij}]
=-\eta r\tau^2\widetilde G_{ij}
}
$$

与 PiSSA 对比：

$$
\begin{aligned}
\mathbb E[\delta\widetilde W^{\mathrm{LoRA}}_{ij}]
&=-\eta r\tau^2\widetilde G_{ij}\\
\delta\widetilde W^{\mathrm{PiSSA}}_{ij}
&\approx-\eta(\widehat\sigma_i+\widehat\sigma_j)
\widetilde G_{ij}
\end{aligned}
$$

**LoRA 的初始更新受到随机低秩子空间的限制，其期望中对各方向采用相同的缩放；PiSSA 则依据预训练权重的奇异值，对不同方向的更新幅度进行加权。**

由此，我们可以推断，PiSSA 可能比 LoRA 收敛得更快。

## 4. QPiSSA

### 4.1 初始量化误差

与 QLoRA 类似，PiSSA 也可以与 NF4 量化结合。记 $\operatorname{nf4}(\cdot)$ 为 NF4 量化后反量化得到的权重，adapter $A,B$ 保持较高精度。

QLoRA 的有效权重为：

$$
W'=\operatorname{nf4}(W)+AB
$$

由于初始化时 $AB=0$，初始量化误差为：

$$
E_{\mathrm{QLoRA}}
=\|W-\operatorname{nf4}(W)\|_*
$$

其中，$\|·\|_*$为核范数：

$$
\|M\|_*=\operatorname{tr}(\sqrt{M^\top M})
=\sum_{i=1}^{\min(m,n)}\sigma_i(M)
$$

QPiSSA 则仅对冻结的残差矩阵 $W_{\mathrm{res}}$ 进行量化：

$$
W'=\operatorname{nf4}(W_{\mathrm{res}})+AB
$$

初始量化误差为：

$$
\begin{aligned}
E_{\mathrm{QPiSSA}}
&=\|W-(\operatorname{nf4}(W_{\mathrm{res}})+A_0B_0)\|_*\\
&=\|W_{\mathrm{res}}-\operatorname{nf4}(W_{\mathrm{res}})\|_*
\end{aligned}
$$

即 QLoRA 的初始误差来自对整个预训练权重的量化，而 QPiSSA 的初始误差仅来自对残差矩阵的量化。

### 4.2 残差矩阵更适合量化

**（1）更小的数值尺度**

由 SVD 的性质可得：

$$
\boxed{
\|W_{\mathrm{res}}\|_F^2
=\|W\|_F^2-\sum_{i=1}^{r}\sigma_i^2
}
$$

移除主要奇异成分后，$W_{\mathrm{res}}$ 具有更小的 Frobenius 范数，即权重元素的平均平方值更小，这通常有利于降低绝对量化误差。

以分块量化为例，对一个权重块 $M_b$，设 $s_b=\max|M_b|$，$Z_b=M_b/s_b$，量化映射为 $q$，则：

$$
M_b-\operatorname{nf4}(M_b)
=s_b(Z_b-q(Z_b))
$$

记整体量化误差矩阵为 $E$，则：

$$
\|E\|_F^2
=\sum_b s_b^2\|Z_b-q(Z_b)\|_F^2
$$

进一步，由 Cauchy–Schwarz 不等式：

$$
\boxed{
\|E\|_F\leq\|E\|_*
\leq\sqrt{\operatorname{rank}(E)}\,\|E\|_F
}
$$

因此，降低量化误差的 Frobenius 范数也会降低其核范数的上界 $\sqrt{\min(m,n)}\|E\|_F$，这有可能降低核范数量化误差。

**（2）更加符合 NF4 的分布假设**

在 PiSSA 原论文中，作者以 LLaMA-2-7B 第一层的 Query 权重为例，得到：

$$
\operatorname{std}(W)=0.0135,\qquad
\operatorname{std}(W_{\mathrm{res}})=0.0034
$$

残差矩阵不仅具有更小的标准差，其数值分布也在该实验中更加接近正态分布。NF4 的量化码本基于正态分布的分位数构造，因此更加适合对这种权重分布进行量化。

## 参考文献

1. Meng, F., Wang, Z., & Zhang, M. (2024). [PiSSA: Principal Singular Values and Singular Vectors Adaptation of Large Language Models](https://arxiv.org/abs/2404.02948). NeurIPS 2024.
2. Hu, E. J., et al. (2022). [LoRA: Low-Rank Adaptation of Large Language Models](https://arxiv.org/abs/2106.09685). ICLR 2022.
3. Dettmers, T., Pagnoni, A., Holtzman, A., & Zettlemoyer, L. (2023). [QLoRA: Efficient Finetuning of Quantized LLMs](https://arxiv.org/abs/2305.14314). NeurIPS 2023.
4. Eckart, C., & Young, G. (1936). [The Approximation of One Matrix by Another of Lower Rank](https://doi.org/10.1007/BF02288367). Psychometrika, 1, 211–218.
5. Mirsky, L. (1960). [Symmetric Gauge Functions and Unitarily Invariant Norms](https://doi.org/10.1093/qmath/11.1.50). The Quarterly Journal of Mathematics, 11(1), 50–59.
